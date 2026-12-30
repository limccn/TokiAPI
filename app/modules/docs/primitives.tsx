// /docs documentation navigation data and workbench-aligned typography primitives.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { copyToClipboard } from "@/lib/clipboard";
import { useHash } from "@/hooks/use-hash";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface DocNavItem {
  readonly id: string;
  readonly label: string;
}

interface DocNavGroup {
  readonly label: string;
  readonly items: readonly DocNavItem[];
}

/** 两级侧栏（组 → 条目）；Start here 是无组标签的单条目。 */
export const DOC_NAV: readonly DocNavGroup[] = [
  { label: "", items: [{ id: "start", label: "Start here" }] },
  {
    label: "Code integration",
    items: [
      { id: "code-curl", label: "curl" },
      { id: "code-openai-sdk", label: "OpenAI SDK" },
      { id: "code-anthropic-sdk", label: "Anthropic SDK" },
    ],
  },
  {
    label: "Agents",
    items: [
      { id: "claude-code", label: "Claude Code" },
      { id: "codex-cli", label: "Codex CLI" },
      { id: "pi", label: "Pi" },
      { id: "opencode", label: "OpenCode" },
      { id: "cursor", label: "Cursor" },
      { id: "other-agents", label: "Other agents" },
    ],
  },
  {
    label: "Routers",
    items: [
      { id: "cc-switch", label: "CC Switch" },
      { id: "magpie", label: "Magpie" },
      { id: "byok-openrouter", label: "BYOK: OpenRouter" },
    ],
  },
  {
    label: "Tokimeki",
    items: [
      { id: "tokimeki", label: "Overview" },
      { id: "tokimeki-install", label: "Install" },
      { id: "tokimeki-host", label: "Host a session" },
      { id: "tokimeki-attach", label: "Attach to a session" },
      { id: "tokimeki-dashboard", label: "Workspace & console" },
    ],
  },
  {
    label: "Reference",
    items: [
      { id: "models", label: "Models & verification" },
      { id: "troubleshooting", label: "Troubleshooting" },
      { id: "api", label: "API endpoints" },
    ],
  },
] as const;

export const FEATURES = [
  {
    title: "One gateway, many providers",
    body: "Every client points at your gateway. TokiAPI routes each model name to the provider you configured, with failover across candidates.",
  },
  {
    title: "Swap the base URL only",
    body: "The official OpenAI and Anthropic SDKs work unchanged — no shims, no SDK forks, no code changes.",
  },
  {
    title: "Team keys",
    body: "One gateway key per person or app, each with its own rate limit and instant revocation.",
  },
  {
    title: "Prepaid, per-token billing",
    body: "Each request is priced against the model table in the console and deducted from the account balance.",
  },
  {
    title: "Optional response cache",
    body: "When caching is enabled for the deployment and on a key, repeated non-streaming requests are served from the edge and consume no upstream tokens.",
  },
  {
    title: "One console for everything",
    body: "Keys, balances, transactions, usage and prices live in the management console — no external dashboard.",
  },
] as const;

export function Code({ children }: { children: string }) {
  return (
    <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
      {children}
    </code>
  );
}

export function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const handleCopy = async () => {
    const ok = await copyToClipboard(code);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex h-8 items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3">
        <span className="truncate font-mono text-xs text-muted-foreground">{label}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
          title={copied ? "Copied" : "Copy"}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? (
            <Check className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function FieldTable({ rows }: { rows: ReadonlyArray<{ field: string; value: string }> }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-44">Field</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.field}>
              <TableCell className="align-top font-medium text-foreground">{row.field}</TableCell>
              <TableCell className="align-top">
                <Code>{row.value}</Code>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function VersionTable({
  rows,
}: {
  rows: ReadonlyArray<{ version: string; status: string; notes: ReactNode }>;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-36">Version</TableHead>
            <TableHead className="w-32">Status</TableHead>
            <TableHead>Notes</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.version}>
              <TableCell className="align-top font-mono text-xs text-foreground">
                {row.version}
              </TableCell>
              <TableCell className="align-top">{row.status}</TableCell>
              <TableCell className="align-top">{row.notes}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

interface DocSectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

/** Top-level section (Start here). */
export function DocSection({ id, title, children }: DocSectionProps) {
  return (
    <section id={id} className="scroll-mt-16 border-t border-border pt-8">
      <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
      <div className="mt-3 space-y-4 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/** Group heading (Code integration / Agents / Routers / Tokimeki / Reference). */
export function DocGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="scroll-mt-16 border-t border-border pt-8">
      <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
        {title}
      </h2>
      <div className="mt-5 space-y-8">{children}</div>
    </section>
  );
}

/** Group item (anchor target). */
export function DocItem({ id, title, children }: DocSectionProps) {
  return (
    <section id={id} className="scroll-mt-16">
      <h3 className="text-base font-semibold tracking-tight text-foreground">{title}</h3>
      <div className="mt-3 space-y-4 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/** Sub-section inside a DocItem. */
export function DocSubSection({ id, title, children }: DocSectionProps) {
  return (
    <div id={id} className="scroll-mt-16 pt-2">
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <div className="mt-2 space-y-3">{children}</div>
    </div>
  );
}

export function NavItems() {
  const hash = useHash();
  const activeId = hash.replace(/^#/, "") || "start";

  return (
    <ul className="space-y-4">
      {DOC_NAV.map((group) => (
        <li key={group.label || group.items[0]?.id}>
          {group.label.length > 0 ? (
            <p className="mb-1.5 px-2 font-mono text-xs font-medium text-muted-foreground/70">
              {group.label}
            </p>
          ) : null}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = activeId === item.id;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className={cn(
                      "block rounded-md px-2 py-1 text-xs font-medium transition-colors",
                      active
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}
