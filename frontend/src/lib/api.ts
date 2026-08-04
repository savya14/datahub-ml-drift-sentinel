import type { ModelAudit, WriteBackState } from "./types";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

export async function listModels(): Promise<ModelAudit[]> {
  const res = await fetch(`${API_BASE}/models`);
  if (!res.ok) throw new Error("Failed to fetch models from backend");
  const data = await res.json();
  
  // Backend returns: [{ urn, name, last_audit? }]
  return data.map((m: any) => {
    let featureDrifts = [];
    let overallRisk = "low";
    let lastChecked = new Date().toISOString();
    let rootCause = "";

    if (m.last_audit) {
      featureDrifts = m.last_audit.feature_results.map((f: any) => ({
        featureName: f.feature_name,
        featureType: "numeric",
        psi: f.psi,
        ksStatistic: undefined,
        ksPValue: f.ks_pvalue,
        riskLevel: f.risk_level.toLowerCase(),
        sourceTable: f.source_entity_urn,
        baselineDistribution: f.baseline_distribution ? f.baseline_distribution.map((x: number) => Math.round(x * 100)) : [],
        currentDistribution: f.current_distribution ? f.current_distribution.map((x: number) => Math.round(x * 100)) : [],
        nullRate: f.null_rate,
        recommendation: f.recommendation
      }));
      overallRisk = m.last_audit.overall_risk.toLowerCase();
      lastChecked = m.last_audit.timestamp;
      rootCause = `Primary drift detected in ${m.last_audit.top_contributing_feature}.`;
    }

    return {
      modelId: m.urn,
      modelName: m.name,
      modelUrn: m.urn,
      overallRisk,
      lastChecked,
      lineage: { nodes: [], edges: [] },
      featureDrifts,
      rootCause,
      writeBack: { status: "not_started" } as WriteBackState
    };
  });
}

export async function getModel(modelId: string): Promise<ModelAudit | undefined> {
  // Backend requires a POST to run the audit dynamically
  const res = await fetch(`${API_BASE}/audit/${encodeURIComponent(modelId)}`, {
    method: "POST"
  });
  if (!res.ok) throw new Error("Failed to run model audit");
  
  const data = await res.json();
  
  // Backend ModelAuditReport mapping to Frontend ModelAudit
  const featureDrifts = data.feature_results.map((f: any) => ({
    featureName: f.feature_name,
    featureType: "numeric",
    psi: f.psi,
    ksStatistic: undefined,
    ksPValue: f.ks_pvalue,
    riskLevel: f.risk_level.toLowerCase(),
    sourceTable: f.source_entity_urn,
    baselineDistribution: f.baseline_distribution ? f.baseline_distribution.map((x: number) => Math.round(x * 100)) : [],
    currentDistribution: f.current_distribution ? f.current_distribution.map((x: number) => Math.round(x * 100)) : [],
    nullRate: f.null_rate,
    recommendation: f.recommendation
  }));

  const featureDatasetUrn = data.feature_results[0]?.source_entity_urn;

  const nodes = data.upstream_entities.map((urn: string) => {
    let nodeType: "table" | "feature_table" | "job" = "table";
    if (urn === featureDatasetUrn) {
      nodeType = "feature_table";
    } else if (urn.includes("dataJob")) {
      nodeType = "job";
    }

    let name = urn;
    if (urn.includes("dataJob")) {
      name = urn.split(",").pop()?.replace(")", "") || urn;
    } else {
      const parts = urn.split(",");
      if (parts.length > 1) name = parts[1];
    }

    return {
      id: urn,
      name,
      nodeType
    };
  });

  // Real edges from backend
  const edges = data.lineage_edges.map((e: any, i: number) => ({
    id: `e${i}`,
    source: e.source,
    target: e.target,
    animated: true,
    style: { stroke: '#CBD5E1', strokeWidth: 2 }
  }));

  nodes.push({
    id: data.model_urn,
    name: data.model_urn.split(",").length > 1 ? data.model_urn.split(",")[1] : data.model_urn,
    nodeType: "model"
  });

  const modelName = data.model_urn.split(",").length > 1 ? data.model_urn.split(",")[1] : data.model_urn;
  const isWritten = data.last_writeback_time !== null && data.last_writeback_time !== undefined;

  return {
    modelId: data.model_urn,
    modelName: modelName,
    modelUrn: data.model_urn,
    overallRisk: data.overall_risk.toLowerCase(),
    lastChecked: data.timestamp,
    lineage: { nodes, edges },
    featureDrifts,
    rootCause: `Primary drift detected in ${data.top_contributing_feature}.`,
    writeBack: isWritten ? {
      status: "written",
      structuredProperties: {
         "Drift Risk": data.overall_risk.toUpperCase(),
         "Features Drifted": featureDrifts.filter((f: any) => f.riskLevel !== "low").length,
         "Upstream Datasets Tagged": nodes.filter((n: any) => n.nodeType !== "model").length
      },
      incidentReportPreview: `Drift incident report generated for ${modelName}. Overall risk: ${data.overall_risk.toUpperCase()}. Top feature: ${data.top_contributing_feature}.`,
      entityUrl: `${import.meta.env.VITE_DATAHUB_URL || "http://localhost:9002"}/mlModels/${data.model_urn}`
    } : { status: "not_started" }
  };
}

// Writeback API
export async function writebackModel(modelUrn: string, payload: any): Promise<void> {
  const res = await fetch(`${API_BASE}/writeback/${encodeURIComponent(modelUrn)}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error("Failed to writeback to DataHub");
}

export function getModelSync(modelId: string): ModelAudit | undefined {
  return undefined; // Deprecated, we don't have sync models anymore
}

export function listModelsSync(): ModelAudit[] {
  return []; // Deprecated
}
