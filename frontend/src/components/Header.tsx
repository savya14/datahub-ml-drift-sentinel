import { Link } from "@tanstack/react-router";
import { useTheme } from "@/lib/theme";
import { Radar, Sun, Moon } from "lucide-react";

export function Header() {
  const { theme, toggle } = useTheme();
  return (
    <header className="border-b border-border">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 py-4">
        <Link to="/" className="flex items-center gap-2 font-mono text-xs sm:text-sm text-[var(--text-primary)] min-w-0">
          <Radar className="h-4 w-4 text-[var(--brand)] flex-shrink-0" />
          <span className="truncate">datahub_ml_drift_sentinel</span>
          <span className="hidden sm:inline-block ml-2 rounded border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            synthetic data
          </span>
        </Link>
        <button
          type="button"
          onClick={toggle}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-raised)] transition-colors"
          aria-label="Toggle theme"
        >
          {theme === "dark" ? (
            <Moon className="h-4.5 w-4.5" />
          ) : (
            <Sun className="h-4.5 w-4.5" />
          )}
        </button>
      </div>
    </header>
  );
}
