import { Github } from "lucide-react";

export function Footer() {
  return (
    <footer className="border-t border-border mt-6 py-6">
      <div className="mx-auto flex max-w-7xl items-center justify-center px-6 text-xs text-[var(--text-secondary)]">
        <a
          href="https://github.com/savya14/datahub-ml-drift-sentinel"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 font-medium text-black dark:text-white hover:opacity-80 transition-opacity"
        >
          <Github className="h-4 w-4" />
          <span>made by savya14</span>
        </a>
      </div>
    </footer>
  );
}
