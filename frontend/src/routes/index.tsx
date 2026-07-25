import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { listModels } from "@/lib/api";
import { parseDatasetName } from "@/lib/utils";
import type { ModelAudit } from "@/lib/types";
import { RiskBadge } from "@/components/RiskBadge";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ModelCardSkeleton } from "@/components/Skeletons";
import { ErrorState } from "@/components/ErrorState";
import { ArrowRight, Activity, Database, AlertTriangle } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DataHub ML Drift Sentinel — monitored models" },
      {
        name: "description",
        content:
          "Overview of monitored production ML models with current drift risk based on PSI and KS tests across upstream features.",
      },
    ],
  }),
  component: Dashboard,
});

function summaryFor(m: ModelAudit): string {
  if (m.featureDrifts.length === 0) {
    return "Not yet audited.";
  }
  const drifted = m.featureDrifts.filter((f) => f.riskLevel !== "low");
  if (drifted.length === 0) {
    return `No drift detected across ${m.featureDrifts.length} monitored features.`;
  }
  const top = [...drifted].sort((a, b) => b.psi - a.psi)[0];
  const datasetName = parseDatasetName(top.sourceTable);
  return `${drifted.length} of ${m.featureDrifts.length} features drifted. Top: ${top.featureName} (PSI ${top.psi.toFixed(2)}) from the ${datasetName} dataset.`;
}

function relTime(iso: string): string {
  const mins = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  return `${h}h ago`;
}

function Dashboard() {
  const [models, setModels] = useState<ModelAudit[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(() => {
    setModels(null);
    setError(null);
    listModels()
      .then(setModels)
      .catch((e: Error) => setError(e));
  }, []);

  useEffect(() => {
    load();
  }, [load, nonce]);

  return (
    <div className="min-h-screen flex flex-col relative overflow-hidden">
      {/* Abstract Background Art removed for a cleaner look */}
      
      <Header />
      <main className="flex-1 flex flex-col mx-auto w-full max-w-7xl px-4 sm:px-6 py-8 sm:py-6 relative z-10">
        <div className="mb-8">
          <h1 className="font-mono text-xl sm:text-2xl text-[var(--text-primary)]">monitored models</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-2xl">
            Production ML models monitored by DataHub Sentinel. Risk and evidence trails are computed from PSI & KS tests on upstream features and written back directly into DataHub's metadata graph as active governance evidence.
          </p>
        </div>

        {error ? (
          <ErrorState
            title="couldn't load the model list"
            message={error.message}
            onRetry={() => setNonce((n) => n + 1)}
          />
        ) : !models ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <ModelCardSkeleton key={i} />
            ))}
          </div>
        ) : models.length === 0 ? (
          <div className="rounded-xl border border-border border-dashed p-12 text-center">
            <h3 className="font-mono text-sm text-[var(--text-primary)]">No models registered</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">No models registered in DataHub yet.</p>
          </div>
        ) : (
          <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {models.map((m) => {
              const isAudited = m.featureDrifts.length > 0;
              return (
                <Link
                  key={m.modelId}
                  to="/models/$modelId"
                  params={{ modelId: m.modelId }}
                  className="group min-w-0 flex flex-col overflow-hidden rounded-xl border border-border bg-[var(--surface)] p-5 transition-colors hover:border-[var(--surface-raised)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-mono text-sm text-[var(--text-primary)] min-w-0 truncate">{m.modelName}</div>
                    {isAudited ? (
                      <RiskBadge level={m.overallRisk} />
                    ) : (
                      <span className="inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs uppercase tracking-wide text-[var(--text-secondary)] bg-[var(--surface-raised)] whitespace-nowrap">
                        Not audited
                      </span>
                    )}
                  </div>
                  {m.modelDescription && (
                    <div className="mt-1 font-sans text-[13px] text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                      {m.modelDescription}
                    </div>
                  )}
                  
                  {isAudited ? (
                    <>
                      <p className="mt-4 flex-1 text-sm text-[var(--text-secondary)] leading-relaxed">
                        {summaryFor(m)}
                      </p>
                      <div className="mt-6 flex items-center justify-between">
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          last checked {relTime(m.lastChecked)}
                        </span>
                        <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                      </div>
                    </>
                  ) : (
                    <div className="mt-6 flex-1 flex flex-col items-center justify-center">
                      <div className="w-full text-center rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--surface)] transition-colors hover:opacity-90">
                        Run Audit
                      </div>
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
          
          {/* Subtle geometric node-and-edge pattern in empty space */}
          <div className="w-full flex-1 min-h-[96px] sm:min-h-[128px] my-4 relative pointer-events-none opacity-[0.04] dark:opacity-[0.06]" aria-hidden="true">
            <svg className="absolute inset-0 w-full h-full text-[var(--text-primary)]" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="node-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 4" />
                  <circle cx="40" cy="40" r="1.5" fill="currentColor" />
                  <circle cx="0" cy="0" r="1.5" fill="currentColor" />
                </pattern>
                <linearGradient id="fade-mask-gradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="black" />
                  <stop offset="20%" stopColor="white" />
                  <stop offset="80%" stopColor="white" />
                  <stop offset="100%" stopColor="black" />
                </linearGradient>
                <mask id="fade-mask">
                  <rect width="100%" height="100%" fill="url(#fade-mask-gradient)" />
                </mask>
              </defs>
              <rect width="100%" height="100%" fill="url(#node-grid)" mask="url(#fade-mask)" />
            </svg>
          </div>

          <div className="pt-8 border-t border-[var(--border)]">
            <h2 className="font-mono text-lg text-[var(--text-primary)] mb-6">system overview</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-2 transition-colors hover:border-[var(--surface-raised)]">
                <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <Database className="h-4 w-4 text-[var(--brand)]" />
                  <span className="font-mono text-xs uppercase tracking-wider">Models Monitored</span>
                </div>
                <div className="font-mono text-3xl text-[var(--text-primary)] mt-1">{models.length}</div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-2 transition-colors hover:border-[var(--surface-raised)]">
                <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <Activity className="h-4 w-4 text-[var(--brand)]" />
                  <span className="font-mono text-xs uppercase tracking-wider">Features Audited</span>
                </div>
                <div className="font-mono text-3xl text-[var(--text-primary)] mt-1">
                  {models.reduce((acc, m) => acc + m.featureDrifts.length, 0)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-2 transition-colors hover:border-[var(--surface-raised)]">
                <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <AlertTriangle className="h-4 w-4 text-orange-500" />
                  <span className="font-mono text-xs uppercase tracking-wider">Active Incidents</span>
                </div>
                <div className="font-mono text-3xl text-[var(--text-primary)] mt-1">
                  {models.filter(m => m.overallRisk === "high" || m.overallRisk === "medium").length}
                </div>
              </div>
            </div>
          </div>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
