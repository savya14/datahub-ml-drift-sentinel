import { BarChart, Bar, XAxis, ResponsiveContainer, Tooltip } from "recharts";
import type { FeatureDrift } from "@/lib/types";
import { RiskBadge } from "./RiskBadge";
import { parseDatasetName } from "@/lib/utils";

// Custom tooltip for a premium production feel
const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[var(--surface-raised)] border border-[var(--border)] rounded-md shadow-lg p-2.5 min-w-[120px] text-xs font-sans z-50 -translate-x-[110%]">
        <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono mb-2 border-b border-[var(--border)] pb-1.5">
          Distribution Bin {label}
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <div className="w-2 h-2 rounded-sm bg-[var(--text-muted)]"></div>
              Baseline
            </div>
            <div className="font-mono text-[var(--text-primary)]">{payload[0].value}%</div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <div className="w-2 h-2 rounded-sm bg-[var(--primary)]"></div>
              Current
            </div>
            <div className="font-mono text-[var(--primary)]">{payload[1]?.value ?? 0}%</div>
          </div>
        </div>
      </div>
    );
  }
  return null;
};

function MiniDist({ feature }: { feature: FeatureDrift }) {
  const data = feature.baselineDistribution.map((b, i) => ({
    bin: String(i + 1),
    baseline: b,
    current: feature.currentDistribution[i] ?? 0,
  }));
  return (
    <div className="h-10 w-24">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} barGap={1} barCategoryGap={2}>
          <XAxis dataKey="bin" hide />
          <Tooltip
            content={<CustomTooltip />}
            cursor={{ fill: "var(--surface-raised)" }}
            position={{ y: -65 }}
            allowEscapeViewBox={{ x: true, y: true }}
            isAnimationActive={false}
          />
          <Bar dataKey="baseline" fill="var(--text-muted)" radius={1} />
          <Bar dataKey="current" fill="var(--primary)" radius={1} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const num = (n: number, d = 2) => n.toFixed(d);

export function DriftTable({ features }: { features: FeatureDrift[] }) {
  const sorted = [...features].sort((a, b) => b.psi - a.psi);
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-left font-mono text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              <th className="px-3 py-2 font-normal">feature</th>
              <th className="px-3 py-2 font-normal">type</th>
              <th className="px-3 py-2 font-normal">psi</th>
              <th className="px-3 py-2 font-normal whitespace-nowrap">ks d</th>
              <th className="px-3 py-2 font-normal whitespace-nowrap">ks p</th>
              <th className="px-3 py-2 font-normal whitespace-nowrap">null rate</th>
              <th className="px-3 py-2 font-normal">risk</th>
              <th className="px-3 py-2 font-normal">recommendation</th>
              <th className="px-3 py-2 font-normal whitespace-nowrap">baseline vs current</th>
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center font-mono text-xs text-[var(--text-muted)]">
                  No features audited yet. Click "Run audit" to sweep the lineage graph.
                </td>
              </tr>
            ) : (
              sorted.map((f) => (
              <tr
                key={f.featureName}
                className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--surface-raised)] transition-colors"
              >
                <td className="px-3 py-2 font-mono text-[13px] text-[var(--text-primary)]">
                  {f.featureName}
                  <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                    from {parseDatasetName(f.sourceTable) ? (
                      <a 
                        href={`${import.meta.env.VITE_DATAHUB_URL || "http://localhost:9002"}/dataset/${f.sourceTable}`}
                        target="_blank" 
                        rel="noreferrer"
                        className="hover:underline text-[var(--brand)] font-medium"
                      >
                        the {parseDatasetName(f.sourceTable)} dataset
                      </a>
                    ) : (
                      "an unknown dataset"
                    )}
                  </div>
                </td>
                <td className="px-3 py-2 font-sans text-xs text-[var(--text-secondary)]">
                  {f.featureType}
                </td>
                <td className="px-3 py-2 font-mono text-[13px] text-[var(--text-primary)]">
                  {num(f.psi)}
                </td>
                <td className="px-3 py-2 font-mono text-[12px] text-[var(--text-secondary)]">
                  {f.ksStatistic != null ? num(f.ksStatistic) : "—"}
                </td>
                <td className="px-3 py-2 font-mono text-[12px] text-[var(--text-secondary)]">
                  {f.ksPValue != null ? num(f.ksPValue, 3) : "—"}
                </td>
                <td className="px-3 py-2 font-mono text-[12px] text-[var(--text-secondary)]">
                  {f.nullRate != null ? `${num(f.nullRate * 100, 1)}%` : "—"}
                </td>
                <td className="px-3 py-2">
                  <RiskBadge level={f.riskLevel} />
                </td>
                <td className="px-3 py-2 font-sans text-xs text-[var(--text-secondary)] min-w-[200px] whitespace-normal">
                  {f.recommendation ? (
                    <div className="flex flex-col gap-1">
                      {f.recommendation.split(" | ").map((rec, i) => (
                        <span key={i}>{rec}</span>
                      ))}
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-3 py-2">
                  <MiniDist feature={f} />
                </td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
