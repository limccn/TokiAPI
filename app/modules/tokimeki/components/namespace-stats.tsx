// /meki overview header stats: one row, three columns (namespace + counts).
import { Card } from "@/components/ui/card";
import type { OverviewCounts } from "../lib/overview-stats";
import { CopyButton } from "./copy-button";

export interface NamespaceStatsProps {
  readonly namespace: string | undefined;
  readonly sessions: OverviewCounts;
  readonly tokens: OverviewCounts;
}

function CountColumn({ label, counts }: { label: string; counts: OverviewCounts }) {
  return (
    <div className="min-w-0 border-l border-border px-3 py-3 first:border-l-0 sm:px-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{counts.total}</span>
        <span className="truncate text-xs text-muted-foreground">{counts.active} active</span>
      </p>
    </div>
  );
}

export function NamespaceStats({ namespace, sessions, tokens }: NamespaceStatsProps) {
  return (
    <Card>
      <div className="grid grid-cols-[1.3fr_1fr_1fr]">
        <div className="min-w-0 px-3 py-3 sm:px-4">
          <p className="text-xs text-muted-foreground">Namespace</p>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <code
              className="truncate font-mono text-2xl font-semibold tracking-tight"
              title={namespace}
            >
              {namespace ?? "…"}
            </code>
            <CopyButton
              value={namespace ?? ""}
              label="Copy namespace"
              iconOnly
              variant="ghost"
              className="size-6 sm:size-7"
              disabled={namespace === undefined}
            />
          </div>
        </div>
        <CountColumn label="Sessions" counts={sessions} />
        <CountColumn label="Tokens" counts={tokens} />
      </div>
    </Card>
  );
}
