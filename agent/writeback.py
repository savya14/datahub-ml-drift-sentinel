"""
Phase 4 — Write-Back to DataHub: writeback.py

Writes ModelAuditReport results back to DataHub:
1. Adds structured properties (drift_psi_score, drift_risk_level,
   last_checked_timestamp) on churn_features and each drifted upstream entity.
2. Saves/updates an incident report document linked to the churn_model URN.

Uses the DataHub Python SDK for both operations (MetadataChangeProposalWrapper
with DatahubRestEmitter), ensuring proper token-based auth via DATAHUB_GMS_TOKEN.

Idempotency: structured properties are emitted as UPSERT (overwriting previous
values). Documents use a deterministic URN derived from the title, so re-running
updates the same document rather than creating duplicates.
"""

import hashlib
import json
import os
import sys
import time
from dataclasses import asdict

import jinja2
from datahub.emitter.mcp import MetadataChangeProposalWrapper
from datahub.emitter.rest_emitter import DatahubRestEmitter
from datahub.metadata.schema_classes import (
    AuditStampClass,
    DocumentContentsClass,
    DocumentInfoClass,
    DocumentStatusClass,
    IncidentInfoClass,
    IncidentSourceClass,
    IncidentSourceTypeClass,
    IncidentStateClass,
    IncidentStatusClass,
    IncidentSummaryDetailsClass,
    IncidentTypeClass,
    IncidentsSummaryClass,
    RelatedAssetClass,
    StructuredPropertiesClass,
    StructuredPropertyDefinitionClass,
    StructuredPropertyValueAssignmentClass,
)

# Add project root to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from agent.run_audit import FeatureRiskResult, ModelAuditReport


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

PROP_PSI = "urn:li:structuredProperty:drift_psi_score"
PROP_RISK = "urn:li:structuredProperty:drift_risk_level"
PROP_TIMESTAMP = "urn:li:structuredProperty:last_checked_timestamp"

INCIDENT_TITLE_PREFIX = "Drift Incident Report"


def _get_emitter() -> DatahubRestEmitter:
    gms_url = os.environ.get("DATAHUB_GMS_URL", "http://localhost:8080")
    gms_token = os.environ.get("DATAHUB_GMS_TOKEN")
    return DatahubRestEmitter(gms_server=gms_url, token=gms_token)


def ensure_structured_property_definitions() -> None:
    """
    Ensure the drift-related structured property definitions exist in DataHub.

    DataHub GMS rejects structured property value assignments if the property
    definition entity doesn't already exist.  Emitting the definition is an
    idempotent UPSERT — safe to call on every writeback.
    """
    emitter = _get_emitter()

    prop_defs = [
        (
            "drift_psi_score",
            "Drift PSI Score",
            "Population Stability Index score from the latest drift audit",
            "urn:li:dataType:datahub.string",
        ),
        (
            "drift_risk_level",
            "Drift Risk Level",
            "Risk level (LOW / MEDIUM / HIGH) from the latest drift audit",
            "urn:li:dataType:datahub.string",
        ),
        (
            "last_checked_timestamp",
            "Last Checked Timestamp",
            "ISO-8601 timestamp of the most recent drift audit",
            "urn:li:dataType:datahub.string",
        ),
    ]

    for qname, display_name, description, value_type in prop_defs:
        mcp = MetadataChangeProposalWrapper(
            entityUrn=f"urn:li:structuredProperty:{qname}",
            aspect=StructuredPropertyDefinitionClass(
                qualifiedName=qname,
                displayName=display_name,
                description=description,
                valueType=value_type,
                entityTypes=["urn:li:entityType:datahub.dataset"],
                cardinality="SINGLE",
            ),
        )
        emitter.emit(mcp)

    print("  ✓ Structured property definitions ensured")


# ---------------------------------------------------------------------------
# 1. Structured Properties Write-Back
# ---------------------------------------------------------------------------

def write_structured_properties(report: ModelAuditReport) -> None:
    """
    Emit structured properties (drift_psi_score, drift_risk_level,
    last_checked_timestamp) to churn_features and each entity with
    MEDIUM or HIGH drift.

    The StructuredPropertiesClass aspect is an UPSERT — re-emitting with
    the same propertyUrns overwrites the previous values, ensuring idempotency.
    """
    # Ensure property definitions exist before assigning values
    ensure_structured_property_definitions()

    emitter = _get_emitter()

    # Collect unique entity URNs to tag.
    # Always tag the feature dataset (source_entity_urn) with the worst-case overall.
    entities_to_tag: dict[str, FeatureRiskResult] = {}

    if not report.feature_results:
        return

    worst_result = max(report.feature_results, key=lambda r: r.psi)
    feature_urn = report.feature_results[0].source_entity_urn
    # The overall risk for the feature dataset should match the report's overall risk
    worst_result.risk_level = report.overall_risk
    entities_to_tag[feature_urn] = worst_result

    # Load feature_to_raw from config (Fallback for fine-grained lineage)
    import yaml
    config_path = os.path.join(os.path.dirname(__file__), "models.yaml")
    try:
        with open(config_path, "r") as f:
            config = yaml.safe_load(f)
            model_name = report.model_urn.split(",")[1]
            feature_to_raw = config.get(model_name, {}).get("feature_to_raw", {})
    except Exception as e:
        print(f"Warning: Could not load feature mappings from models.yaml: {e}")
        feature_to_raw = {}

    # "urn:li:dataset:(urn:li:dataPlatform:custom,churn_features,PROD)"
    parts = feature_urn.split(",")
    if len(parts) >= 3:
        platform = parts[0].split("(")[1]
        env = parts[2].strip(")")
    else:
        platform = "urn:li:dataPlatform:custom"
        env = "PROD"

    # Find the worst drifted feature for each raw table
    raw_table_worst_result: dict[str, FeatureRiskResult] = {}
    for feature_result in report.feature_results:
        if feature_result.risk_level in ("MEDIUM", "HIGH"):
            raw_table_name = feature_to_raw.get(feature_result.feature_name)
            if raw_table_name:
                if raw_table_name not in raw_table_worst_result:
                    raw_table_worst_result[raw_table_name] = feature_result
                elif feature_result.psi > raw_table_worst_result[raw_table_name].psi:
                    raw_table_worst_result[raw_table_name] = feature_result
            else:
                print(f"Warning: No upstream table mapping found in config for feature '{feature_result.feature_name}'. Skipping tag application for its raw table.")

    for raw_table_name, worst_feat_result in raw_table_worst_result.items():
        raw_table_urn = f"urn:li:dataset:({platform},{raw_table_name},{env})"
        entities_to_tag[raw_table_urn] = worst_feat_result

    for entity_urn, result in entities_to_tag.items():
        mcp = MetadataChangeProposalWrapper(
            entityUrn=entity_urn,
            aspect=StructuredPropertiesClass(
                properties=[
                    StructuredPropertyValueAssignmentClass(
                        propertyUrn=PROP_PSI,
                        values=[str(round(result.psi, 4))],
                    ),
                    StructuredPropertyValueAssignmentClass(
                        propertyUrn=PROP_RISK,
                        values=[result.risk_level],
                    ),
                    StructuredPropertyValueAssignmentClass(
                        propertyUrn=PROP_TIMESTAMP,
                        values=[report.timestamp],
                    ),
                ]
            ),
        )
        emitter.emit(mcp)
        entity_name = entity_urn.split(",")[1] if "," in entity_urn else entity_urn
        print(f"  ✓ Structured properties set on {entity_name}")


# ---------------------------------------------------------------------------
# 2. Incident Report Document
# ---------------------------------------------------------------------------

def _render_incident_report(report: ModelAuditReport) -> str:
    """Render the incident report markdown from the Jinja2 template."""
    template_dir = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "templates"
    )
    env = jinja2.Environment(
        loader=jinja2.FileSystemLoader(template_dir),
        undefined=jinja2.StrictUndefined,
    )
    template = env.get_template("incident-report.md.tmpl")

    risk_counts = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
    for r in report.feature_results:
        risk_counts[r.risk_level] += 1

    model_name = report.model_urn.split(",")[1]
    return template.render(
        model_name=model_name,
        model_urn=report.model_urn,
        timestamp=report.timestamp,
        overall_risk=report.overall_risk,
        top_contributing_feature=report.top_contributing_feature,
        high_count=risk_counts["HIGH"],
        medium_count=risk_counts["MEDIUM"],
        low_count=risk_counts["LOW"],
        feature_results=report.feature_results,
    )


def write_incident_report(report: ModelAuditReport) -> str:
    """
    Render and save/update the incident report document in DataHub.

    Uses a deterministic URN derived from the document title so that
    re-running always updates the same document (idempotency).
    Preserves the original 'created' timestamp on subsequent runs.

    Returns the document URN.
    """
    emitter = _get_emitter()

    model_name = report.model_urn.split(",")[1]
    title = f"{INCIDENT_TITLE_PREFIX} — {model_name}"
    content = _render_incident_report(report)

    # Deterministic URN from title for idempotent upsert
    doc_id = hashlib.md5(title.encode()).hexdigest()[:16]
    doc_urn = f"urn:li:document:drift-sentinel-{doc_id}"

    now_ms = int(time.time() * 1000)
    actor = "urn:li:corpuser:datahub"

    # Preserve the original created timestamp if the document already exists
    created_stamp = AuditStampClass(time=now_ms, actor=actor)
    try:
        from datahub.ingestion.graph.client import DataHubGraph, DataHubGraphConfig
        gms_url = os.environ.get("DATAHUB_GMS_URL", "http://localhost:8080")
        gms_token = os.environ.get("DATAHUB_GMS_TOKEN", "")
        graph = DataHubGraph(DataHubGraphConfig(server=gms_url, token=gms_token, timeout_sec=5))
        existing = graph.get_aspect(doc_urn, DocumentInfoClass)
        if existing is not None and existing.created is not None:
            created_stamp = existing.created
    except Exception:
        pass  # First run or connectivity issue — use current time

    mcp = MetadataChangeProposalWrapper(
        entityUrn=doc_urn,
        aspect=DocumentInfoClass(
            status=DocumentStatusClass(state="PUBLISHED"),
            contents=DocumentContentsClass(text=content),
            created=created_stamp,
            lastModified=AuditStampClass(time=now_ms, actor=actor),
            title=title,
            relatedAssets=[RelatedAssetClass(asset=report.model_urn)],
        ),
    )
    emitter.emit(mcp)
    print(f"  ✓ Incident report saved: {doc_urn}")

    return doc_urn


def write_native_incident(report: ModelAuditReport) -> str:
    """
    Emit a native DataHub Incident entity (urn:li:incident:<id>) and update
    IncidentsSummary on upstream dataset entities when risk level is MEDIUM or HIGH.
    """
    import traceback
    if report.overall_risk.upper() not in ("HIGH", "MEDIUM"):
        print("  ✓ Overall risk is LOW — skipping native incident creation")
        return ""

    emitter = _get_emitter()
    now_ms = int(time.time() * 1000)
    actor = "urn:li:corpuser:datahub"

    model_name = report.model_urn.split(",")[1]
    incident_id = hashlib.md5(f"{report.model_urn}-drift-incident".encode()).hexdigest()[:16]
    incident_urn = f"urn:li:incident:{incident_id}"

    top_feature = report.top_contributing_feature
    top_result = next((r for r in report.feature_results if r.feature_name == top_feature), None)
    psi_str = f" (PSI {top_result.psi:.2f})" if top_result else ""

    title = f"Model Drift Incident — {model_name} ({report.overall_risk.upper()} RISK)"
    message = f"{report.overall_risk.upper()} drift detected in {top_feature}{psi_str}"
    description = (
        f"Automated drift audit detected {report.overall_risk.upper()} risk in {model_name}.\n\n"
        f"Primary drift detected in **{top_feature}**{psi_str}.\n"
        f"Audited features: {len(report.feature_results)} total."
    )

    # Collect target entities: model_urn + feature dataset + mapped raw upstream datasets
    target_entities = [report.model_urn]
    
    # Load feature_to_raw from config for upstream raw dataset mapping
    import yaml
    config_path = os.path.join(os.path.dirname(__file__), "models.yaml")
    try:
        with open(config_path, "r") as f:
            config = yaml.safe_load(f)
            feature_to_raw = config.get(model_name, {}).get("feature_to_raw", {})
    except Exception as e:
        print(f"Warning: Could not load feature mappings from models.yaml: {e}")
        feature_to_raw = {}

    for r in report.feature_results:
        if r.risk_level in ("MEDIUM", "HIGH"):
            if r.source_entity_urn not in target_entities:
                target_entities.append(r.source_entity_urn)
            raw_table_name = feature_to_raw.get(r.feature_name)
            if raw_table_name:
                parts = r.source_entity_urn.split(",")
                platform = parts[0].split("(")[1] if len(parts) >= 3 else "urn:li:dataPlatform:custom"
                env = parts[2].strip(")") if len(parts) >= 3 else "PROD"
                raw_urn = f"urn:li:dataset:({platform},{raw_table_name},{env})"
                if raw_urn not in target_entities:
                    target_entities.append(raw_urn)

    priority = 0 if report.overall_risk.upper() == "HIGH" else 1

    # 1. Emit IncidentInfo aspect on urn:li:incident:<id>
    incident_info_aspect = IncidentInfoClass(
        type=IncidentTypeClass.CUSTOM,
        customType="ML_MODEL_DRIFT",
        title=title,
        description=description,
        entities=target_entities,
        status=IncidentStatusClass(
            state=IncidentStateClass.ACTIVE,
            lastUpdated=AuditStampClass(time=now_ms, actor=actor),
            message=message,
        ),
        created=AuditStampClass(time=now_ms, actor=actor),
        source=IncidentSourceClass(type=IncidentSourceTypeClass.MANUAL),
        startedAt=now_ms,
        priority=priority,
    )

    mcp_inc = MetadataChangeProposalWrapper(
        entityUrn=incident_urn,
        aspect=incident_info_aspect,
    )

    try:
        emitter.emit(mcp_inc)
    except Exception as e:
        print(f"[ERROR] Failed to emit IncidentInfo aspect for {incident_urn}: {e}")
        print(traceback.format_exc())
        raise

    # 2. Emit IncidentsSummary aspect on dataset entities (DataHub GMS only supports IncidentsSummary on datasets/charts/etc., not mlModel)
    inc_summary = IncidentsSummaryClass(
        activeIncidents=[incident_urn],
        activeIncidentDetails=[
            IncidentSummaryDetailsClass(
                urn=incident_urn,
                type=IncidentTypeClass.CUSTOM,
                createdAt=now_ms,
                priority=priority,
            )
        ],
    )

    for entity_urn in target_entities:
        if entity_urn.startswith("urn:li:dataset:"):
            mcp_summary = MetadataChangeProposalWrapper(
                entityUrn=entity_urn,
                aspect=inc_summary,
            )
            try:
                emitter.emit(mcp_summary)
            except Exception as e:
                print(f"[ERROR] Failed to emit IncidentsSummary for {entity_urn}: {e}")
                print(traceback.format_exc())

    print(f"  ✓ Native DataHub incident emitted: {incident_urn}")
    return incident_urn


# ---------------------------------------------------------------------------
# Combined write-back
# ---------------------------------------------------------------------------

def writeback(report: ModelAuditReport) -> dict:
    """Run all write-back operations for a completed audit report."""
    print("\n=== Phase 4: Writing results back to DataHub ===")

    print("\n1. Setting structured properties on upstream entities...")
    write_structured_properties(report)

    print("\n2. Saving incident report document...")
    doc_urn = write_incident_report(report)

    print("\n3. Emitting native DataHub incident entity...")
    incident_urn = write_native_incident(report)

    # Determine primary dataset URN (from top contributing feature)
    top_feature = report.top_contributing_feature
    top_result = next((r for r in report.feature_results if r.feature_name == top_feature), None)
    if not top_result and report.feature_results:
        top_result = report.feature_results[0]
    
    primary_dataset_urn = top_result.source_entity_urn if top_result else None

    print("\n=== Write-back complete ===")
    
    # Save writeback state to cache
    from datetime import datetime
    from backend.cache import load_cache, save_cache
    cache = load_cache()
    if report.model_urn not in cache:
        cache[report.model_urn] = {}
    cache[report.model_urn]["last_writeback_time"] = datetime.utcnow().isoformat()
    if primary_dataset_urn:
        cache[report.model_urn]["primary_dataset_urn"] = primary_dataset_urn
    if incident_urn:
        cache[report.model_urn]["incident_urn"] = incident_urn
    if doc_urn:
        cache[report.model_urn]["doc_urn"] = doc_urn
    save_cache(cache)

    return {
        "status": "success",
        "incident_urn": incident_urn,
        "doc_urn": doc_urn,
        "primary_dataset_urn": primary_dataset_urn,
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Write audit results back to DataHub")
    parser.add_argument(
        "--report-json",
        type=str,
        help="Path to a JSON file containing a ModelAuditReport",
    )
    args = parser.parse_args()

    if args.report_json:
        with open(args.report_json) as f:
            data = json.load(f)
        report = ModelAuditReport(
            model_urn=data["model_urn"],
            timestamp=data["timestamp"],
            feature_results=[FeatureRiskResult(
                feature_name=fr["feature_name"],
                source_entity_urn=fr["source_entity_urn"],
                psi=fr["psi"],
                ks_pvalue=fr.get("ks_pvalue"),
                risk_level=fr["risk_level"],
                baseline_distribution=fr.get("baseline_distribution", []),
                current_distribution=fr.get("current_distribution", []),
            ) for fr in data["feature_results"]],
            overall_risk=data["overall_risk"],
            top_contributing_feature=data["top_contributing_feature"],
        )
        writeback(report)
    else:
        print("Usage: python agent/writeback.py --report-json <path>")
        print("Or import and call writeback(report) from run_audit.py")
