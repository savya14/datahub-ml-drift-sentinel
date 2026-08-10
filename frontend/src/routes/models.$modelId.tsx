import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileText, Radar } from "lucide-react";
import { getModel, runModelAudit } from "@/lib/api";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { RiskBadge } from "@/components/RiskBadge";
import { LineageGraph } from "@/components/LineageGraph";
import { DriftTable } from "@/components/DriftTable";
import { RootCauseCallout } from "@/components/RootCauseCallout";
import { WriteBackPanel } from "@/components/WriteBackPanel";
import { AuditLog, type AuditLogLine } from "@/components/AuditLog";
import { IncidentReport } from "@/components/IncidentReport";
import { LineageGraphSkeleton } from "@/components/Skeletons";
import { ErrorState } from "@/components/ErrorState";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { LineageEdge, LineageNode, ModelAudit } from "@/lib/types";

export const Route = createFileRoute("/models/$modelId")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.modelId} — drift audit` },
      {
        name: "description",
        content: `Drift audit for ${params.modelId}.`,
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ModelDetail,
});

// Topological order from source nodes toward the model.
function sweepOrder(nodes: LineageNode[], edges: LineageEdge[]): LineageNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, number>();
  nodes.forEach((n) => incoming.set(n.id, 0));
  edges.forEach((e) => incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1));
  const remaining = new Map(incoming);
  const queue: string[] = [];
  const seen = new Set<string>();
  nodes.forEach((n) => {
    if ((incoming.get(n.id) ?? 0) === 0) queue.push(n.id);
  });
  const out: LineageNode[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (node) out.push(node);
    edges
      .filter((e) => e.source === id)
      .forEach((e) => {
        remaining.set(e.target, (remaining.get(e.target) ?? 1) - 1);
        if ((remaining.get(e.target) ?? 0) <= 0) queue.push(e.target);
      });
  }
  return out;
}

function psiForNode(model: ModelAudit, node: LineageNode): number {
  if (node.nodeType === "table") {
    const relevant = model.featureDrifts.filter((f) => f.sourceTable === node.name);
    if (!relevant.length) return 0;
    return Math.max(...relevant.map((f) => f.psi));
  }
  if (!model.featureDrifts || model.featureDrifts.length === 0) return 0;
  return Math.max(...model.featureDrifts.map((f) => f.psi));
}

function ModelDetail() {
  const { modelId } = Route.useParams();
  const [model, setModel] = useState<ModelAudit | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    setModel(null);
    setError(null);
    setNotFound(false);
    getModel(modelId)
      .then((m) => {
        if (!m) {
          setNotFound(true);
        } else {
          setModel(m);
          document.title = `${m.modelName} — drift audit`;
        }
      })
      .catch((e: Error) => setError(e));
  }, [modelId, nonce]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-8 sm:py-6 animate-fade-in-up">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          back to models
        </Link>

        {error ? (
          <div className="mt-8">
            <ErrorState
              title={`couldn't load ${modelId}`}
              message={error.message}
              onRetry={() => setNonce((n) => n + 1)}
            />
          </div>
        ) : notFound ? (
          <div className="mt-8 font-mono text-sm text-[var(--text-muted)]">
            model not found: {modelId}
          </div>
        ) : !model ? (
          <LoadingDetail />
        ) : (
          <LoadedDetail model={model} />
        )}
      </main>
      <Footer />
    </div>
  );
}

function LoadingDetail() {
  return (
    <div className="mt-6 space-y-6">
      <div className="space-y-2">
        <div className="h-6 w-56 rounded bg-[var(--surface-raised)] animate-pulse" />
        <div className="h-3 w-96 max-w-full rounded bg-[var(--surface-raised)] animate-pulse" />
      </div>
      <LineageGraphSkeleton />
    </div>
  );
}

function LoadedDetail({ model: initialModel }: { model: ModelAudit }) {
  const [currentModel, setCurrentModel] = useState<ModelAudit>(initialModel);

  useEffect(() => {
    setCurrentModel(initialModel);
  }, [initialModel]);

  const isAudited = currentModel.featureDrifts.length > 0;
  const lastChecked = currentModel.lastChecked
    ? new Date(currentModel.lastChecked).toLocaleString()
    : "never checked";

  const order = useMemo(
    () => sweepOrder(currentModel.lineage.nodes, currentModel.lineage.edges),
    [currentModel.lineage],
  );

  const initialLogLines: AuditLogLine[] = useMemo(() => {
    if (!currentModel.featureDrifts || currentModel.featureDrifts.length === 0) return [];
    return order.map((node) => {
      const psi = psiForNode(currentModel, node);
      const status: "ok" | "flagged" = psi >= 0.1 ? "flagged" : "ok";
      return {
        nodeId: node.id,
        nodeName: node.name,
        psi,
        status,
        done: true,
      };
    });
  }, [currentModel, order]);

  const [auditActive, setAuditActive] = useState(false);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() =>
    initialLogLines.length > 0 ? new Set(initialLogLines.map((l) => l.nodeId)) : new Set(),
  );
  const [logLines, setLogLines] = useState<AuditLogLine[]>(initialLogLines);
  const [hasRun, setHasRun] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (!auditActive) {
      setLogLines(initialLogLines);
      if (initialLogLines.length > 0) {
        setCheckedIds(new Set(initialLogLines.map((l) => l.nodeId)));
      } else {
        setCheckedIds(new Set());
      }
    }
  }, [initialLogLines, auditActive]);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const runAudit = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setAuditActive(true);
    setCheckedIds(new Set());
    setLogLines([]);
    setActiveNodeId(null);

    // Trigger backend POST /audit endpoint in parallel
    const auditPromise = runModelAudit(currentModel.modelUrn).catch((err) => {
      console.error("Backend audit failed:", err);
      return null;
    });

    const total = 3400;
    const step = Math.floor(total / Math.max(order.length, 1));
    const settleDelay = Math.floor(step * 0.55);

    order.forEach((node, i) => {
      const startAt = i * step;
      const psi = psiForNode(currentModel, node);
      const status: "ok" | "flagged" = psi >= 0.1 ? "flagged" : "ok";

      timers.current.push(
        setTimeout(() => {
          setActiveNodeId(node.id);
          setLogLines((prev) => [
            ...prev,
            { nodeId: node.id, nodeName: node.name, psi, status, done: false },
          ]);
        }, startAt),
      );

      timers.current.push(
        setTimeout(() => {
          setCheckedIds((prev) => {
            const next = new Set(prev);
            next.add(node.id);
            return next;
          });
          setLogLines((prev) =>
            prev.map((l) => (l.nodeId === node.id ? { ...l, done: true } : l)),
          );
        }, startAt + settleDelay),
      );
    });

    timers.current.push(
      setTimeout(async () => {
        const freshModel = await auditPromise;
        if (freshModel) {
          setCurrentModel(freshModel);
        }
        setActiveNodeId(null);
        setAuditActive(false);
        setHasRun(true);
      }, order.length * step + 100),
    );
  }, [order, currentModel]);

  return (
    <>
      <div className="mt-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="font-mono text-xl sm:text-2xl text-[var(--text-primary)] break-all">
              {currentModel.modelName}
            </h1>
            {isAudited ? (
              <RiskBadge level={currentModel.overallRisk} />
            ) : (
              <span className="inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs uppercase tracking-wide text-[var(--text-secondary)] bg-[var(--surface-raised)] whitespace-nowrap">
                Not audited
              </span>
            )}
          </div>
          {currentModel.modelDescription && (
            <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-3xl leading-relaxed">
              {currentModel.modelDescription}
            </p>
          )}
          <div className="mt-3 font-mono text-[11px] text-[var(--text-muted)]">
            {isAudited ? `last checked ${lastChecked}` : "never checked"}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Sheet open={reportOpen} onOpenChange={setReportOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-raised)] px-3.5 py-2 font-sans text-sm text-[var(--text-primary)] transition-colors"
              >
                <FileText className="h-4 w-4 text-[var(--text-secondary)]" />
                Incident report
              </button>
            </SheetTrigger>
            <SheetContent
              side="right"
              className="w-full sm:max-w-lg overflow-y-auto bg-[var(--surface)] border-l border-[var(--border)]"
            >
              <SheetHeader className="sr-only">
                <SheetTitle>Incident report for {currentModel.modelName}</SheetTitle>
                <SheetDescription>
                  Full drift audit report with per-feature breakdown and recommended action.
                </SheetDescription>
              </SheetHeader>
              <IncidentReport model={currentModel} />
            </SheetContent>
          </Sheet>

          <button
            type="button"
            onClick={runAudit}
            disabled={auditActive}
            className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-raised)] disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2 font-sans text-sm text-[var(--text-primary)] transition-colors"
          >
            <Radar
              className="h-4 w-4 text-[var(--primary)]"
              style={{
                animation: auditActive ? "spin 1.5s linear infinite" : "none",
              }}
            />
            {auditActive ? "Auditing..." : "Run audit"}
          </button>
        </div>
      </div>

      <section className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 flex flex-col space-y-6 min-w-0">
          <div>
            <div className="mb-3 flex items-baseline justify-between gap-2 flex-wrap">
              <h2 className="font-mono text-sm uppercase tracking-wide text-[var(--text-secondary)]">
                lineage
              </h2>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {currentModel.lineage.nodes.length} nodes ·{" "}
                {currentModel.lineage.edges.length} edges
              </span>
            </div>
            <LineageGraph
              nodes={currentModel.lineage.nodes}
              edges={currentModel.lineage.edges}
              auditActive={auditActive}
              activeNodeId={activeNodeId}
              checkedNodeIds={checkedIds}
            />
          </div>

          <AuditLog lines={logLines} active={auditActive} className="flex-1" />

        </div>

        <div className="flex flex-col space-y-6 min-w-0">
          <RootCauseCallout model={currentModel} />
          <WriteBackPanel model={currentModel} className="flex-1" />
        </div>
      </section>

      <div
        className="mt-8 min-w-0"
        style={{
          transition: "opacity 300ms ease",
          opacity: auditActive ? 0.5 : 1,
        }}
      >
        <h2 className="mb-3 font-mono text-sm uppercase tracking-wide text-[var(--text-secondary)]">
          statistical evidence breakdown
          {hasRun && (
            <span className="ml-2 font-mono text-[10px] normal-case tracking-normal text-[var(--accent)]">
              updated
            </span>
          )}
        </h2>
        <DriftTable features={currentModel.featureDrifts} />
      </div>

    </>
  );
}
