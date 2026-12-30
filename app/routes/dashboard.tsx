// /dashboard — Asymmetric Developer Gateway Telemetry Workbench.
// Left (8/12): interactive primary trend canvas (Spend / Requests / Tokens selector tabs + high-res BarChart + stats bar).
// Right (4/12): account ledger KPIs + gateway endpoint copy card + quick links.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Check,
  CircleDollarSign,
  Coins,
  Copy,
  KeyRound,
  Tag,
  Terminal,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import { useSession } from "@/hooks/use-session";
import { useApiConfig } from "@/hooks/use-api-config";
import { useUsage } from "@/modules/usage/hooks/use-usage";
import { useLifetimeCost } from "@/modules/usage/hooks/use-lifetime-cost";
import {
  buildRangeSeries,
  getTzOffsetMin,
  rangeGranularity,
  RANGE_OPTIONS,
} from "@/modules/usage/range";
import type { UsageRange } from "@/modules/usage/types";
import { useKeys } from "@/modules/keys/hooks/use-keys";
import { copyToClipboard } from "@/lib/clipboard";
import { formatNumber, formatNumberCompact, formatUsd, formatUsdShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HeaderPill, WorkbenchHeader } from "@/components/layout/workbench-header";
import { BarChart } from "@/components/charts/bar-chart";
import { ErrorState } from "@/components/ui/states";

type MetricKey = "cost" | "requests" | "tokens";
type RangeOption = (typeof RANGE_OPTIONS)[number];

const SHORT_RANGE_LABELS: Record<UsageRange, string> = {
  today: "Today",
  yesterday: "1d",
  last14: "14d",
  last30: "30d",
};

interface MetricSpec {
  metric: MetricKey;
  label: string;
  icon: ReactNode;
  format: (value: number) => string;
}

const METRICS: readonly MetricSpec[] = [
  {
    metric: "cost",
    label: "Spend",
    icon: <CircleDollarSign className="size-3.5" aria-hidden="true" />,
    format: formatUsdShort,
  },
  {
    metric: "requests",
    label: "Requests",
    icon: <Zap className="size-3.5" aria-hidden="true" />,
    format: formatNumber,
  },
  {
    metric: "tokens",
    label: "Tokens",
    icon: <Coins className="size-3.5" aria-hidden="true" />,
    format: formatNumberCompact,
  },
];

function EndpointCopyRow({ url }: { url: string }) {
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
    const ok = await copyToClipboard(url);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={url}>
        {url}
      </code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? "Copied endpoint" : "Copy endpoint"}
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
  );
}

export default function DashboardPage() {
  const { user } = useSession();
  const configQuery = useApiConfig();
  const [range, setRange] = useState<UsageRange>("today");
  const [activeMetric, setActiveMetric] = useState<MetricKey>("cost");
  const tzOffsetMin = useMemo(() => getTzOffsetMin(), []);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const usageQuery = useUsage({ range, tzOffsetMin, limit: 1 });
  const lifetimeQuery = useLifetimeCost();
  const keysQuery = useKeys();

  const aggregates = useMemo(() => usageQuery.data?.aggregates ?? [], [usageQuery.data]);

  const metricsData = useMemo(
    () =>
      METRICS.map((spec) => {
        const series = buildRangeSeries(aggregates, range, tzOffsetMin, nowMs, spec.metric);
        const total = series.reduce((sum, d) => sum + d.value, 0);
        const peak = series.reduce((max, d) => (d.value > max ? d.value : max), 0);
        const activeBuckets = series.filter((d) => d.value > 0).length;
        const avg = activeBuckets > 0 ? total / activeBuckets : 0;
        return { spec, series, total, peak, activeBuckets, avg };
      }),
    [aggregates, range, tzOffsetMin, nowMs],
  );

  const selected =
    metricsData.find((m) => m.spec.metric === activeMetric) ??
    (metricsData[0] as (typeof metricsData)[number]);
  const rangeMeta =
    RANGE_OPTIONS.find((o) => o.value === range) ?? (RANGE_OPTIONS[0] as RangeOption);

  const balance = user?.balance;
  const keysCount = keysQuery.data?.total;
  const lifetimeCost = lifetimeQuery.data?.totalCost;
  const apiBaseUrl = configQuery.data?.apiBaseUrl;
  const endpointUrl = apiBaseUrl ? `${apiBaseUrl.replace(/\/+$/, "")}/v1` : null;

  const isHourBucket = rangeGranularity(range) === "hour";
  const unitShort = isHourBucket ? "h" : "d";
  const activeCount = aggregates.length;
  const activePillLabel = activeCount > 0 ? `${activeCount}${unitShort}` : "Idle";
  const activePillTitle =
    activeCount > 0
      ? `${activeCount} active ${isHourBucket ? "hours" : "days"}`
      : "No activity in selected range";

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Dashboard"
        badge={
          <HeaderPill title={activePillTitle}>
            <span
              className={cn(
                "size-1.5 rounded-full",
                activeCount > 0 ? "bg-success" : "bg-muted-foreground/50",
              )}
              aria-hidden="true"
            />
            {activePillLabel}
          </HeaderPill>
        }
        actions={
          <>
            <div
              role="group"
              aria-label="Time range"
              className="inline-flex items-center rounded-md border border-border bg-card p-0.5"
            >
              {RANGE_OPTIONS.map((option) => {
                const active = range === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    title={option.label}
                    onClick={() => {
                      setRange(option.value);
                      setNowMs(Date.now());
                    }}
                    className={cn(
                      "inline-flex h-7 items-center justify-center rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary/20 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {SHORT_RANGE_LABELS[option.value]}
                  </button>
                );
              })}
            </div>
            <Link
              to="/usage"
              aria-label="Usage"
              title="Usage"
              className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BarChart3 className="size-3.5" aria-hidden="true" />
            </Link>
            <Link
              to="/keys"
              aria-label="API Keys"
              title="API Keys"
              className="inline-flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <KeyRound className="size-3.5" aria-hidden="true" />
            </Link>
          </>
        }
      />

      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 md:px-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left 8 cols: Interactive primary telemetry canvas */}
          <section
            aria-label="Traffic telemetry"
            className="flex flex-col overflow-hidden rounded-lg border border-border bg-card lg:col-span-8"
          >
            {/* Interactive 3-metric selector header */}
            <div
              role="tablist"
              aria-label="Telemetry metric"
              className="grid grid-cols-3 divide-x divide-border border-b border-border"
            >
              {metricsData.map(({ spec, total }) => {
                const isSelected = spec.metric === activeMetric;
                return (
                  <button
                    key={spec.metric}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveMetric(spec.metric)}
                    className={cn(
                      "flex flex-col items-start px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      isSelected
                        ? "bg-primary/10"
                        : "hover:bg-muted/40",
                    )}
                  >
                    <span
                      className={cn(
                        "flex items-center gap-1.5 text-xs font-medium",
                        isSelected ? "text-primary" : "text-muted-foreground",
                      )}
                    >
                      {spec.icon}
                      {spec.label}
                    </span>
                    <span className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                      {usageQuery.isLoading ? "…" : spec.format(total)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Chart stage */}
            <div className="flex flex-1 flex-col justify-between p-4">
              {usageQuery.isError ? (
                <ErrorState
                  message={usageQuery.error.message}
                  onRetry={() => void usageQuery.refetch()}
                />
              ) : (
                <BarChart
                  data={selected.series}
                  height={232}
                  formatValue={selected.spec.format}
                  dense={selected.series.length > 24}
                />
              )}
            </div>

            {/* Telemetry summary footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                <span>
                  Window <strong className="font-medium text-foreground">{rangeMeta.label}</strong>
                </span>
                <span>
                  Peak{" "}
                  <strong className="font-medium text-foreground">
                    {usageQuery.isLoading ? "…" : selected.spec.format(selected.peak)}
                  </strong>
                </span>
                <span>
                  Avg/{unitShort}{" "}
                  <strong className="font-medium text-foreground">
                    {usageQuery.isLoading ? "…" : selected.spec.format(selected.avg)}
                  </strong>
                </span>
              </div>
              <Link
                to="/usage"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline underline-offset-4"
              >
                Breakdown
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </section>

          {/* Right 4 cols: Account ledger + Gateway endpoint + Quick links */}
          <div className="flex flex-col gap-4 lg:col-span-4">
            {/* Account ledger */}
            <section
              aria-label="Account summary"
              className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border"
            >
              <Link
                to="/billing"
                className="group flex items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Wallet className="size-3.5 text-primary" aria-hidden="true" />
                    <span>Balance</span>
                  </div>
                  <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                    {balance === null || balance === undefined ? "—" : formatUsd(balance)}
                  </p>
                </div>
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-foreground"
                  aria-hidden="true"
                />
              </Link>

              <Link
                to="/keys"
                className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <KeyRound className="size-3.5 text-primary" aria-hidden="true" />
                  <span>API keys</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {keysQuery.isLoading ? "…" : formatNumber(keysCount ?? 0)}
                  </span>
                  <ArrowUpRight
                    className="size-3.5 text-muted-foreground/50 transition-colors group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </div>
              </Link>

              <Link
                to="/usage"
                className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <TrendingUp className="size-3.5 text-primary" aria-hidden="true" />
                  <span>All-time spend</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {lifetimeQuery.isLoading
                      ? "…"
                      : lifetimeCost === undefined
                        ? "—"
                        : formatUsd(lifetimeCost)}
                  </span>
                  <ArrowUpRight
                    className="size-3.5 text-muted-foreground/50 transition-colors group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            </section>

            {/* Gateway endpoint & shortcuts */}
            <section
              aria-label="Gateway quick connect"
              className="flex flex-1 flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Base URL</span>
                  <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    OpenAI / Anthropic
                  </span>
                </div>
                {endpointUrl ? (
                  <EndpointCopyRow url={endpointUrl} />
                ) : (
                  <div className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
                    …
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <Link
                  to="/models"
                  className="flex flex-col items-center justify-center gap-1 rounded-md border border-border bg-background px-2 py-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Tag className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Models</span>
                </Link>
                <Link
                  to="/tokimeki"
                  className="flex flex-col items-center justify-center gap-1 rounded-md border border-border bg-background px-2 py-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Terminal className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Tokimeki</span>
                </Link>
                <Link
                  to="/docs"
                  className="flex flex-col items-center justify-center gap-1 rounded-md border border-border bg-background px-2 py-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <BookOpen className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Docs</span>
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
