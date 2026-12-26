// /docs 文档导航数据与排版原语（Phase 3C 从 docs.tsx 拆出）。
import type { ReactNode } from "react";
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
    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
      {children}
    </code>
  );
}

export function CodeBlock({ label, code }: { label: string; code: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-foreground">{label}</p>
      <pre className="overflow-x-auto rounded-lg border bg-card/70 p-4 font-mono text-xs leading-relaxed text-foreground sm:text-sm">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function FieldTable({ rows }: { rows: ReadonlyArray<{ field: string; value: string }> }) {
  return (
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
  );
}

export function VersionTable({
  rows,
}: {
  rows: ReadonlyArray<{ version: string; status: string; notes: ReactNode }>;
}) {
  return (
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
  );
}

interface DocSectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

/** 顶级条目（Start here）：h2 + 顶部分隔线。 */
export function DocSection({ id, title, children }: DocSectionProps) {
  return (
    <section id={id} className="scroll-mt-24 border-t pt-10">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
      <div className="mt-4 space-y-4 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/** 组标题（Code integration / Agents / Routers / Tokimeki / Reference）：h2，弱化 mono 样式。 */
export function DocGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="scroll-mt-24 border-t pt-10">
      <h2 className="font-mono text-xs uppercase tracking-[0.24em] text-brand">{title}</h2>
      <div className="mt-6 space-y-10">{children}</div>
    </section>
  );
}

/** 组内条目：h3，锚点目标。 */
export function DocItem({ id, title, children }: DocSectionProps) {
  return (
    <section id={id} className="scroll-mt-24">
      <h3 className="text-lg font-semibold tracking-tight text-foreground">{title}</h3>
      <div className="mt-3 space-y-4 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/** Tokimeki 内部的 CLI/Web 子标题：h4，不进侧栏。 */
export function DocSubSection({ id, title, children }: DocSectionProps) {
  return (
    <div id={id} className="scroll-mt-24 pt-2">
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <div className="mt-2 space-y-3">{children}</div>
    </div>
  );
}

export function NavItems() {
  return (
    <ul className="space-y-5">
      {DOC_NAV.map((group) => (
        <li key={group.label || group.items[0]?.id}>
          {group.label.length > 0 ? (
            <p className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground/70">
              {group.label}
            </p>
          ) : null}
          <ul className="space-y-1">
            {group.items.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className="block rounded-sm py-0.5 text-sm text-muted-foreground transition-colors hover:text-brand"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
