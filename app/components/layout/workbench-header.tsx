// Shared h-11 sticky workbench top bar (aligned with /tokimeki workspace header).
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

export interface WorkbenchHeaderProps {
  title: string;
  backTo?: string;
  backLabel?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function WorkbenchHeader({
  title,
  backTo,
  backLabel = "Back",
  badge,
  actions,
  className,
}: WorkbenchHeaderProps) {
  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-4 md:px-6",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {backTo ? (
          <Link
            to={backTo}
            aria-label={backLabel}
            title={backLabel}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
        <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {badge ? <div className="flex shrink-0 items-center gap-1.5">{badge}</div> : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
      ) : null}
    </header>
  );
}

/** Standard workbench count/status pill for WorkbenchHeader `badge` slot. */
export function HeaderPill({
  children,
  title,
  className,
}: {
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-0.5 text-xs tabular-nums text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}
