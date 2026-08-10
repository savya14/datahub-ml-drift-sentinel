# DataHub ML Drift Sentinel

DataHub ML Drift Sentinel turns DataHub's own governance layer — lineage,
structured properties, and native document entities — into the system of
record for ML drift incident response.

Built for the **DataHub AI/ML Agent Hackathon**.

- **Repo:** github.com/savya14/datahub-ml-drift-sentinel
- **Stack:** FastAPI backend · React 19 + TanStack Start/Router frontend ·
  DataHub OSS · React Flow for lineage visualization
- **Demo Video:** [Watch the demo](https://youtu.be/1gSRApzNgrU)

---

## Tech Stack

<p align="left">
  <img src="https://skillicons.dev/icons?i=python,fastapi,react,typescript,vite,docker" />
</p>

<p align="left">
  <img src="https://img.shields.io/badge/DataHub-OSS-blue?style=for-the-badge" />
  <img src="https://img.shields.io/badge/TanStack-Start%20%2F%20Router-ff4154?style=for-the-badge" />
  <img src="https://img.shields.io/badge/React%20Flow-Lineage%20Visualization-ff0072?style=for-the-badge" />
  <img src="https://img.shields.io/badge/PSI%20%2F%20KS-Drift%20Detection-6f42c1?style=for-the-badge" />
</p>

---

## Architecture

```mermaid
graph TD
    FE[Frontend: React / Vite] -->|1. GET /models, POST /audit & /writeback| BE[Backend: FastAPI]
    BE -->|2. GraphQL searchAcrossLineage| DHG[DataHub GraphQL API]
    BE -->|3. Compute PSI / KS Stats| DE[Drift Engine]
    DE -.->|Feature Audit Evidence| BE
    BE -->|4. Approval Gate| AG[Review Before Write]
    AG -->|5. Writeback via DataHub SDK| DHS[Structured Properties + Incident Document]
    DHS -->|6. System of Record| DHSOR[DataHub]
```

---

## Why this runs fully local

Per hackathon rules, only OSS DataHub is allowed — there's no shared cloud
instance to connect to, so the full stack (DataHub, backend, frontend) runs
on your own machine. Hosting the stack for judges isn't required: a
walkthrough video, this repo, and clear setup instructions are sufficient.
This is also the exact path we've tested and confirmed working end to end.

---

## Setup & Running Instructions

### Prerequisites

* Docker Desktop, with **at least 8GB RAM** allocated
  (Docker Desktop → Settings → Resources → Memory)
* Python 3.12
* Node.js 18+

### 1. Backend environment

Install dependencies first — this installs `acryl-datahub`, which provides
the `datahub` CLI used in the next step.

```bash
python3.12 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

### 2. Start DataHub

```bash
datahub docker quickstart
```

First run pulls images and takes a few minutes. Once it reports healthy:

* DataHub UI: http://localhost:9002 (login: `datahub` / `datahub`)
* DataHub GMS API: http://localhost:8080

### 3. Seed DataHub with models, lineage, and structured properties

```bash
export DATAHUB_GMS_URL="http://localhost:8080"
export DATAHUB_GMS_TOKEN="<your_personal_access_token>"  # only if token auth is enabled
python data/seed_lineage.py
```

This creates three ML model entities (`churn_model`, `fraud_model`,
`pricing_model`) in DataHub, each with real lineage back to their upstream
raw datasets, plus structured properties (owner, version, framework,
baseline accuracy, etc.)

> **Note:** To see the true zero-state (no models audited yet), ensure `data/audit_cache.json` contains `{}` before starting the backend. A fresh clone should already be in this state.

### 4. Reset to a clean demo state

The repo may carry cached audit results from prior dev/rehearsal runs.
Clear them so the app starts from zero incidents:

```bash
python scripts/reset_demo_state.py
```

This script:

* Re-seeds all three models with their original structured properties
  (UPSERT — no duplicates)
* Deletes any previously-written incident report documents
* Clears drift-related structured properties (`drift_psi_score`,
  `drift_risk_level`, `last_checked_timestamp`) from upstream dataset
  entities
* Verifies no duplicate structured properties exist on any model
* Clears the backend's local audit cache

Safe to re-run any time you want a clean slate — every operation is
idempotent.

### 5. Run the backend

```bash
export DATAHUB_GMS_URL="http://localhost:8080"
python backend/main.py
```

Runs at `http://localhost:8000`. Verify it's responding:

```bash
curl http://localhost:8000/models
```

### 6. Run the frontend

In a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Runs at `http://localhost:5173`.

### Port summary

| Service         | Port   | Description                    |
| --------------- | ------ | ------------------------------ |
| **DataHub GMS** | `8080` | DataHub REST & GraphQL API     |
| **DataHub UI**  | `9002` | Native DataHub web application |
| **Backend API** | `8000` | FastAPI Sentinel server        |
| **Frontend UI** | `5173` | React / Vite dashboard         |

### Environment variables

**Backend:**

| Variable            | Default                                          |
| ------------------- | ------------------------------------------------ |
| `DATAHUB_GMS_URL`   | `http://localhost:8080`                          |
| `DATAHUB_GMS_TOKEN` | *(empty — only needed if token auth is enabled)* |
| `ALLOWED_ORIGINS`   | `*`                                              |

**Frontend** (`frontend/.env.example`):

| Variable           | Default                 |
| ------------------ | ----------------------- |
| `VITE_API_URL`     | `http://localhost:8000` |
| `VITE_DATAHUB_URL` | `http://localhost:9002` |

### Alternative: `docker-compose.yml`

A `docker-compose.yml` in the repo root can start DataHub + the backend
together (`docker compose up -d`). As of this writing it's missing a
Kafka Schema Registry service that DataHub's GMS depends on, so it will
hang and time out. Use `datahub docker quickstart` above — it's the
confirmed-working path — unless this has been fixed.

---

## Data authenticity note

> **Important:** All model entities (`churn_model`, `fraud_model`,
> `pricing_model`), dataset entities (`raw_transactions`, `raw_payments`,
> `churn_features`, etc.), lineage relationships, training jobs, and
> `StructuredProperty` schemas are **real DataHub metadata entities**,
> created and stored directly in DataHub via its SDK.
>
> The feature value rows in the underlying CSV files are **intentionally**
> **synthetic**, engineered for a legible demo — they guarantee
> deterministic, readable drift signals for demonstration purposes.

---

## API Endpoints

| Method | Endpoint                 | Description                                                                                                   |
| ------ | ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/models`                | Discovers and returns all registered `mlModel` entities from DataHub, with their latest computed drift audit. |
| `POST` | `/audit/{model_urn}`     | Walks lineage and computes PSI & KS statistical drift evidence across all upstream features.                  |
| `POST` | `/writeback/{model_urn}` | Publishes structured properties and an incident document directly to DataHub as the system of record.         |

> **Note:** `GET /models` returns each model's latest available audit when
> one exists. The frontend's "Run audit" button triggers a new
> `POST /audit/{model_urn}` request, which walks the model's lineage and
> recomputes the PSI/KS drift evidence before returning the live audit
> results to the frontend.

---

## Three models

The repo is seeded with three models to show the system generalizes
rather than being a single rigged case:

1. **`churn_model`** — intentionally engineered with drifting data
   (`refund_rate` PSI is significantly shifted, `signup_channel` also
   flags). Reliably flags **HIGH** risk and produces a clear root-cause
   incident report.
2. **`fraud_model`** — intentionally engineered with stable data. Reliably
   flags **LOW** risk, providing a clean contrast case for normal
   operational behavior.
3. **`pricing_model`** — shows a middle case: `discount_depth` drifts
   moderately while other features stay stable, flagging **MEDIUM** risk.

---

## Rehearsing the demo

Before each rehearsal, reset to a clean state (see step 4 above):

```bash
python scripts/reset_demo_state.py
```

### Suggested demo order

1. **Open DataHub** on the target model entity (e.g. `churn_model`) first,
   showing its current clean state — no incident documents, baseline
   structured properties only.
2. **Switch to the Sentinel app** and navigate to that model's detail
   page — lineage graph, feature list, no drift history yet.
3. **Run audit** to trigger a live `POST /audit/{model_urn}` request. The
   backend walks the model's DataHub lineage, recomputes PSI/KS drift
   statistics across the upstream features, and returns the resulting
   audit evidence while the frontend animates the lineage sweep.
4. **Review the root-cause callout and write-back panel** to see the
   exact evidence that will be published.
5. **Confirm "Write to DataHub"** to publish the incident report and
   structured properties.
6. **Switch back to DataHub and refresh** — the model now has an active
   incident document attached, and its upstream datasets carry drift
   properties.

For contrast, repeat steps 2–3 on `fraud_model` (stays LOW risk, no
incident) or `pricing_model` (MEDIUM risk, single drifted feature).

---

## Project structure

```
.
├── agent/                lineage_walker.py, run_audit.py, writeback.py, models.yaml
├── backend/               FastAPI app (main.py, cache.py)
├── drift_engine/          KS-test / PSI drift detection, recommendations
├── data/                  seed_lineage.py, baseline/current feature CSVs
├── frontend/               React 19 + TanStack Start UI, React Flow lineage viz
├── docs/                  PRD.md, BUILD_SPEC.md
├── examples/              sample_incident_report.md
├── templates/             incident-report.md.tmpl
├── scripts/               reset_demo_state.py
├── skills/datahub-ml-drift/   OSS-contributed DataHub skill
├── docker-compose.yml     full local stack (see note above — currently broken)
├── Dockerfile              backend image
├── run_cmd.txt             manual setup command reference
└── README.md
```

## Output artifacts

* `examples/sample_incident_report.md` — a real incident report written
  back to DataHub, for review without running the full stack.

## OSS contribution

This project's DataHub skill has been submitted upstream as
[PR #42](https://github.com/datahub-project/datahub-skills/pull/42) to
`github.com/datahub-project/datahub-skills`. Source for this PR is in the
`skills/datahub-ml-drift/` directory of this repository.

## Notes for reviewers

* If anything above doesn't work as described, it's a bug in this
  README — please flag it and it'll get fixed fast.

## License

Apache 2.0 (see `LICENSE`)
