// Interactive multi-screen Product Showcase for the / open-source portal.
// Renders crisp, theme-native, Retina-sharp preview frames of Dashboard, Providers, and Tokimeki.
import { useState } from "react";
import {
  CircleDollarSign,
  Coins,
  KeyRound,
  LayoutDashboard,
  Server,
  Terminal,
  Wallet,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

type ShowcaseTab = "dashboard" | "providers" | "tokimeki";

const TABS: ReadonlyArray<{
  readonly id: ShowcaseTab;
  readonly label: string;
  readonly path: string;
  readonly icon: typeof LayoutDashboard;
}> = [
  { id: "dashboard", label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { id: "providers", label: "Providers", path: "/providers", icon: Server },
  { id: "tokimeki", label: "Tokimeki", path: "/tokimeki", icon: Terminal },
];

const DEMO_BARS = [18, 26, 42, 31, 64, 52, 88, 74, 49, 61, 95, 78, 56, 44, 71, 84, 62, 38];

export function ProductShowcase() {
  const [active, setActive] = useState<ShowcaseTab>("dashboard");
  const current = TABS.find((t) => t.id === active) ?? (TABS[0] as (typeof TABS)[number]);

  return (
    <section aria-label="Product showcase" className="mt-14">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Console preview"
          className="inline-flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = tab.id === active;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActive(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Browser window frame */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {/* Window chrome bar */}
        <div className="flex h-9 items-center justify-between border-b border-border/60 bg-[hsl(222_28%_6%)] px-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-border" />
            <span className="size-2.5 rounded-full bg-border" />
            <span className="size-2.5 rounded-full bg-border" />
          </div>
          <span className="rounded-sm border border-border/70 bg-background px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
            tokiapi.app{current.path}
          </span>
          <span className="w-10" aria-hidden="true" />
        </div>

        {/* Fixed-height preview stage (zero layout shift across tabs) */}
        <div className="grid min-h-[340px] grid-cols-1 bg-background md:grid-cols-[11rem_minmax(0,1fr)]">
          {/* Mini sidebar rail */}
          <div className="hidden flex-col justify-between border-r border-border bg-[hsl(222_28%_6%)] p-2.5 md:flex">
            <div className="space-y-1">
              <div className="mb-2 flex items-center gap-2 px-2 py-1 text-xs font-semibold text-foreground">
                <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
                TokiAPI
              </div>
              {["Dashboard", "API Keys", "Billing", "Usage", "Providers", "Models", "Tokimeki"].map(
                (item) => {
                  const isCurrent =
                    (active === "dashboard" && item === "Dashboard") ||
                    (active === "providers" && item === "Providers") ||
                    (active === "tokimeki" && item === "Tokimeki");
                  return (
                    <div
                      key={item}
                      className={cn(
                        "rounded-md px-2 py-1 text-xs font-medium",
                        isCurrent ? "bg-primary/15 text-primary" : "text-muted-foreground",
                      )}
                    >
                      {item}
                    </div>
                  );
                },
              )}
            </div>
            <div className="flex items-center gap-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
              <span className="flex size-6 items-center justify-center rounded-sm bg-primary/15 font-mono text-xs text-primary">
                A
              </span>
              <span className="truncate">admin@tokiapi.app</span>
            </div>
          </div>

          {/* Preview body */}
          <div className="flex flex-col">
            {active === "dashboard" ? (
              <DashboardPreview />
            ) : active === "providers" ? (
              <ProvidersPreview />
            ) : (
              <TokimekiPreview />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function DashboardPreview() {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex h-10 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-foreground">Dashboard</span>
          <span className="inline-flex items-center gap-1 rounded-sm border border-border/80 bg-card px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-success" />
            18h
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-sm border border-border bg-card p-0.5 text-xs">
          <span className="rounded-sm bg-primary/20 px-2 py-0.5 font-medium text-primary">
            Today
          </span>
          <span className="px-2 py-0.5 text-muted-foreground">14d</span>
          <span className="px-2 py-0.5 text-muted-foreground">30d</span>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-3 p-4 lg:grid-cols-12">
        <div className="flex flex-col overflow-hidden rounded-md border border-border bg-card lg:col-span-8">
          <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
            <div className="bg-primary/10 px-3 py-2">
              <div className="flex items-center gap-1 text-xs text-primary">
                <CircleDollarSign className="size-3" />
                Spend
              </div>
              <div className="mt-1 text-base font-semibold tabular-nums text-foreground">
                $14.82
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Zap className="size-3" />
                Requests
              </div>
              <div className="mt-1 text-base font-semibold tabular-nums text-foreground">2,418</div>
            </div>
            <div className="px-3 py-2">
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Coins className="size-3" />
                Tokens
              </div>
              <div className="mt-1 text-base font-semibold tabular-nums text-foreground">6.4M</div>
            </div>
          </div>
          <div className="flex flex-1 items-end gap-1.5 px-4 pb-3 pt-6">
            {DEMO_BARS.map((pct, i) => (
              <div key={i} className="flex flex-1 flex-col items-center">
                <div
                  className="w-full rounded-t-sm bg-primary/70"
                  style={{ height: `${Math.round(pct * 1.25)}px` }}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:col-span-4">
          <div className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
            <div className="px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Wallet className="size-3 text-primary" />
                Balance
              </div>
              <div className="mt-1 text-base font-semibold tabular-nums text-foreground">
                $128.40
              </div>
            </div>
            <div className="flex items-center justify-between px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <KeyRound className="size-3 text-primary" />
                API keys
              </span>
              <span className="font-semibold tabular-nums text-foreground">6</span>
            </div>
          </div>
          <div className="rounded-md border border-border bg-card p-3">
            <div className="text-xs text-muted-foreground">Base URL</div>
            <div className="mt-1.5 truncate rounded-sm border border-border bg-background px-2 py-1 font-mono text-xs text-foreground">
              https://api.example.com/v1
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProvidersPreview() {
  const rows = [
    {
      name: "Anthropic Primary",
      type: "anthropic",
      route: "P1 default",
      url: "https://api.anthropic.com",
      status: "enabled",
    },
    {
      name: "OpenAI Direct",
      type: "openai",
      route: "P1 default",
      url: "https://api.openai.com/v1",
      status: "enabled",
    },
    {
      name: "Gemini AI Studio",
      type: "gemini",
      route: "P2 fallback",
      url: "https://generativelanguage.googleapis.com",
      status: "enabled",
    },
    {
      name: "OpenRouter Backup",
      type: "openai",
      route: "P3 fallback",
      url: "https://openrouter.ai/api/v1",
      status: "enabled",
    },
  ];
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex h-10 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-foreground">Providers</span>
          <span className="rounded-sm border border-border/80 bg-card px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
            4
          </span>
        </div>
        <span className="rounded-sm bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
          + Add provider
        </span>
      </div>
      <div className="p-4">
        <div className="overflow-hidden rounded-md border border-border bg-card">
          <div className="grid grid-cols-12 border-b border-border bg-muted/20 px-3 py-2 text-xs font-medium text-muted-foreground">
            <span className="col-span-4">Name</span>
            <span className="col-span-3">Protocol</span>
            <span className="col-span-3">Base URL</span>
            <span className="col-span-2 text-right">Status</span>
          </div>
          <div className="divide-y divide-border text-xs">
            {rows.map((r) => (
              <div key={r.name} className="grid grid-cols-12 items-center px-3 py-2.5">
                <span className="col-span-4 truncate font-medium text-foreground">{r.name}</span>
                <span className="col-span-3 flex items-center gap-1">
                  <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-xs">
                    {r.type}
                  </span>
                  <span className="hidden font-mono text-xs text-muted-foreground xl:inline">
                    {r.route}
                  </span>
                </span>
                <span className="col-span-3 truncate font-mono text-muted-foreground">{r.url}</span>
                <span className="col-span-2 text-right">
                  <span className="rounded-full border border-success/20 bg-success/12 px-2 py-0.5 text-xs text-success">
                    {r.status}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function TokimekiPreview() {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex h-10 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-foreground">Workspace</span>
          <span className="inline-flex items-center gap-1 rounded-sm border border-border/80 bg-card px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-success" />
            2/2
          </span>
        </div>
        <span className="rounded-sm border border-border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
          E2E Encrypted PTY
        </span>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-2 p-3 sm:grid-cols-2">
        <div className="flex flex-col overflow-hidden rounded-md border border-border bg-[hsl(222_28%_6%)]">
          <div className="flex h-8 items-center justify-between border-b border-border/80 bg-card px-2.5 text-xs">
            <span className="flex items-center gap-1.5 font-mono text-foreground">
              <span className="size-1.5 rounded-full bg-success" />
              claude-code
            </span>
            <span className="font-mono text-muted-foreground">120x36</span>
          </div>
          <div className="space-y-1.5 p-3 font-mono text-xs text-muted-foreground">
            <div>
              <span className="text-primary">$</span> tokimeki host -- claude
            </div>
            <div className="text-success">Relay connected (E2E verified)</div>
            <div className="text-foreground">Share: https://tokiapi.app/tokimeki/attach#t-k8m2</div>
            <div>&gt; Refactoring API gateway routes…</div>
          </div>
        </div>
        <div className="flex flex-col overflow-hidden rounded-md border border-border bg-[hsl(222_28%_6%)]">
          <div className="flex h-8 items-center justify-between border-b border-border/80 bg-card px-2.5 text-xs">
            <span className="flex items-center gap-1.5 font-mono text-foreground">
              <span className="size-1.5 rounded-full bg-success" />
              wrangler-tail
            </span>
            <span className="font-mono text-muted-foreground">viewer</span>
          </div>
          <div className="space-y-1.5 p-3 font-mono text-xs text-muted-foreground">
            <div>
              <span className="text-primary">$</span> npx wrangler tail --format pretty
            </div>
            <div>POST /v1/messages 200 OK (312ms)</div>
            <div>POST /v1/responses 200 OK (184ms)</div>
            <div className="text-success">Circuit healthy (4/4 upstreams)</div>
          </div>
        </div>
      </div>
    </div>
  );
}
