import os
import sys
import logging
import requests
from typing import List, Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import uvicorn

# Add project root to path for imports
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from agent.run_audit import run_audit
from agent.writeback import writeback
from agent.run_audit import ModelAuditReport as AgentModelAuditReport
from agent.run_audit import FeatureRiskResult as AgentFeatureRiskResult
from backend.cache import load_cache, save_cache

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="DataHub ML Drift Sentinel API")

_allowed_origins = os.environ.get("ALLOWED_ORIGINS", "*")
cors_origins = (
    ["*"] if _allowed_origins == "*"
    else [o.strip() for o in _allowed_origins.split(",")]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Exception Handling (C2)
# ---------------------------------------------------------------------------

class DataHubUnavailable(Exception): pass
class DataHubAuthError(Exception): pass

def safe_datahub_call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except (requests.exceptions.ConnectionError, requests.exceptions.Timeout):
        raise DataHubUnavailable("Cannot reach DataHub GMS server (Connection Refused or Timeout)")
    except requests.exceptions.HTTPError as e:
        if e.response and e.response.status_code == 401:
            raise DataHubAuthError("DATAHUB_GMS_TOKEN is invalid or expired")
        raise

@app.exception_handler(DataHubUnavailable)
async def handle_unavailable(request, exc):
    return JSONResponse(status_code=503, content={"error": "datahub_unavailable", "message": str(exc)})

@app.exception_handler(DataHubAuthError)
async def handle_auth_error(request, exc):
    return JSONResponse(status_code=502, content={"error": "datahub_auth_error", "message": str(exc)})


# ---------------------------------------------------------------------------
# Pydantic models for API
# ---------------------------------------------------------------------------

class FeatureRiskResult(BaseModel):
    feature_name: str
    source_entity_urn: str
    psi: float
    ks_pvalue: Optional[float] = None
    risk_level: str
    baseline_distribution: List[float]
    current_distribution: List[float]
    null_rate: Optional[float] = None
    recommendation: Optional[str] = None

class LineageEdge(BaseModel):
    source: str
    target: str

class ModelAuditReport(BaseModel):
    model_urn: str
    timestamp: str
    feature_results: List[FeatureRiskResult]
    overall_risk: str
    top_contributing_feature: str
    upstream_entities: List[str] = []
    lineage_edges: List[LineageEdge] = []
    last_writeback_time: Optional[str] = None
    primary_dataset_urn: Optional[str] = None

class ModelOption(BaseModel):
    urn: str
    name: str
    last_audit: Optional[dict] = None
    last_written_at: Optional[str] = None

# ---------------------------------------------------------------------------
# API Endpoints
# ---------------------------------------------------------------------------

def fetch_from_datahub():
    from datahub.ingestion.graph.client import DataHubGraph, DataHubGraphConfig
    gms_url = os.environ.get("DATAHUB_GMS_URL", "http://localhost:8080")
    gms_token = os.environ.get("DATAHUB_GMS_TOKEN", "")
    graph = DataHubGraph(DataHubGraphConfig(server=gms_url, token=gms_token, timeout_sec=5))
    
    results = graph.execute_graphql('''
        query search($input: SearchInput!) {
          search(input: $input) {
            searchResults {
              entity {
                urn
                ... on MLModel {
                  properties {
                    name
                  }
                }
              }
            }
          }
        }
    ''', {'input': {'type': 'MLMODEL', 'query': '*', 'start': 0, 'count': 50}})
    return results

@app.get("/models", response_model=List[ModelOption])
async def get_models():
    """Fetch all ML Models from DataHub."""
    try:
        results = await run_in_threadpool(safe_datahub_call, fetch_from_datahub)
        
        cache = load_cache()
        models = []
        search_results = results.get("search", {}).get("searchResults", [])
        for res in search_results:
            entity = res.get("entity", {})
            urn = entity.get("urn")
            props = entity.get("properties") or {}
            
            # fallback to extracting name from URN if properties missing
            name = props.get("name")
            if not name and urn:
                parts = urn.split(",")
                if len(parts) >= 2:
                    name = parts[1]
                else:
                    name = urn
            
            if urn and name:
                last_audit = cache.get(urn)
                last_written_at = last_audit.get("last_writeback_time") if last_audit else None
                models.append(ModelOption(urn=urn, name=name, last_audit=last_audit, last_written_at=last_written_at))
                
        return models
        
    except (DataHubUnavailable, DataHubAuthError):
        raise
    except Exception as e:
        logger.error(f"Error fetching models: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/audit/{model_urn:path}", response_model=ModelAuditReport)
async def get_audit_endpoint(model_urn: str):
    """Get drift audit report for a specific model (from cache if available, or un-audited baseline)."""
    try:
        cache = load_cache()
        if model_urn in cache:
            return cache[model_urn]
            
        parts = model_urn.split(",")
        if len(parts) < 2:
            raise ValueError(f"Invalid model URN format: {model_urn}")
            
        model_name = parts[1]
        
        # Build lineage structure for the model without running drift calculations
        from agent.run_audit import get_audit_config
        from agent.lineage_walker import get_lineage_paths_between
        
        upstream_list = []
        lineage_edges = []
        try:
            config = get_audit_config(model_name)
            target_urns = config["target_urns"]
            paths = get_lineage_paths_between(model_urn, target_urns)
            
            upstream_entities = set()
            edges_set = set()
            for target, path_nodes in paths.items():
                rev_path = list(reversed(path_nodes))
                for i in range(len(rev_path) - 1):
                    edges_set.add((rev_path[i], rev_path[i+1]))
                    upstream_entities.add(rev_path[i])
                if len(rev_path) > 0:
                    upstream_entities.add(rev_path[-1])
            upstream_entities.discard(model_urn)
            upstream_list = sorted(list(upstream_entities))
            lineage_edges = [LineageEdge(source=s, target=t) for s, t in edges_set]
        except Exception as err:
            logger.warning(f"Could not build lineage for unaudited model {model_name}: {err}")
            
        return ModelAuditReport(
            model_urn=model_urn,
            timestamp="",
            feature_results=[],
            overall_risk="NOT_AUDITED",
            top_contributing_feature="",
            upstream_entities=upstream_list,
            lineage_edges=lineage_edges
        )
    except Exception as e:
        logger.error(f"Error getting audit: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/audit/{model_urn:path}", response_model=ModelAuditReport)
async def run_audit_endpoint(model_urn: str):
    """Run drift audit for a specific model."""
    try:
        logger.info(f"Running audit for {model_urn}")
        
        parts = model_urn.split(",")
        if len(parts) < 2:
            raise ValueError(f"Invalid model URN format: {model_urn}")
            
        model_name = parts[1]
        
        # run the actual agent in a threadpool to prevent blocking the event loop
        agent_report = await run_in_threadpool(run_audit, model_name)
        
        # update cache
        cache = load_cache()
        if model_urn in cache:
            if "last_writeback_time" in cache[model_urn]:
                agent_report.last_writeback_time = cache[model_urn]["last_writeback_time"]
            if "primary_dataset_urn" in cache[model_urn]:
                agent_report.primary_dataset_urn = cache[model_urn]["primary_dataset_urn"]

        import dataclasses
        audit_data = dataclasses.asdict(agent_report)
        cache[model_urn] = audit_data
        save_cache(cache)
        
        return agent_report
        
    except Exception as e:
        logger.error(f"Error running audit: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/writeback/{model_urn:path}")
async def writeback_endpoint(model_urn: str, report: ModelAuditReport):
    """Write audit results back to DataHub."""
    try:
        logger.info(f"Writing back results for {model_urn}")
        
        from agent.run_audit import LineageEdge as AgentLineageEdge
        agent_report = AgentModelAuditReport(
            model_urn=report.model_urn,
            timestamp=report.timestamp,
            feature_results=[
                AgentFeatureRiskResult(
                    feature_name=f.feature_name,
                    source_entity_urn=f.source_entity_urn,
                    psi=f.psi,
                    ks_pvalue=f.ks_pvalue,
                    risk_level=f.risk_level,
                    baseline_distribution=f.baseline_distribution,
                    current_distribution=f.current_distribution,
                    null_rate=f.null_rate,
                    recommendation=f.recommendation
                ) for f in report.feature_results
            ],
            overall_risk=report.overall_risk,
            top_contributing_feature=report.top_contributing_feature,
            upstream_entities=report.upstream_entities,
            lineage_edges=[
                AgentLineageEdge(source=e.source, target=e.target) for e in report.lineage_edges
            ]
        )
        
        # execute writeback in threadpool
        res = await run_in_threadpool(writeback, agent_report)
        return {
            "status": "success",
            "message": f"Write-back complete for {model_urn}",
            "primary_dataset_urn": res.get("primary_dataset_urn"),
            "incident_urn": res.get("incident_urn"),
            "doc_urn": res.get("doc_urn"),
        }
        
    except Exception as e:
        logger.error(f"Error in writeback: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
