// /usage — Interactive Split Usage Analytics Workbench.
// Inline filter toolbar + unified 3-metric interactive stage (BarChart + DonutChart side by side) + Request Details table.
import { useMemo, useState, type ReactNode } from "react";
import { CalendarDays, CircleDollarSign, Coins, Zap } from "lucide-react";
import type { UsageRange } from "@/modules/usage/types";
import { useUsageReport } from "@/modules/usage/hooks/use-usage-report";
import { buildRangeSeries, getTzOffsetMin, RANGE_OPTIONS } from "@/modules/usage/range";
import { buildModelCostSeries, buildTokenSplitSeries } from "@/modules/usage/series";
import { useKeys } from "@/modules/keys/hooks/use-keys";
import { useUsers } from "@/modules/users/hooks/use-users";
import { useSession } from "@/hooks/use-session";
import { useIsMobile } from "@/hooks/use-media-query";
import {
  daysAgoParam,
  formatDateOnly,
  formatDateTime,
  formatDateTimeShort,
  formatNumber,
  formatNumberCompact,
  formatShortDate,
  formatUsd,
  formatUsdShort,
  toDateParam,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { HeaderPill, WorkbenchHeader } from "@/components/layout/workbench-header";
import { BarChart } from "@/components/charts/bar-chart";
import { DonutChart, CHART_COLORS } from "@/components/charts/donut-chart";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { ErrorState, EmptyState } from "@/components/ui/states";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const LIMIT = 20;
const RANGE_POPOVER_PANEL = { width: 288, height: 158 };
const STATUS_ORDER = ["success", "cached", "error", "rejected"] as const;

const STATUS_COLORS: Record<string, string> = {
  success: "hsl(145 55% 44%)",
  cached: "hsl(38 80% 50%)",
  error: "hsl(0 70% 56%)",
  rejected: "hsl(var(--muted-foreground))",
};

type AnalyticsMetric = "cost" | "requests" | "tokens";

export default function UsagePage() {
  const { user } = useSession();
  const isAdmin = user?.role === "admin";
  const isMobile = useIsMobile();

  const [range, setRange] = useState<UsageRange | "custom">("today");
  const [from, setFrom] = useState(() => daysAgoParam(30));
  const [to, setTo] = useState(() => toDateParam(new Date()));
  const [keyId, setKeyId] = useState<number | undefined>(undefined);
  const [userId, setUserId] = useState<number | undefined>(undefined);
  const [status, setStatus] = useState<"all" | "success" | "error" | "cached" | "rejected">("all");
  const [activeMetric, setActiveMetric] = useState<AnalyticsMetric>("cost");
  const tzOffsetMin = useMemo(() => getTzOffsetMin(), []);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);

  const keysQuery = useKeys();
  const usersQuery = useUsers(isAdmin ? { limit: 100 } : { limit: 1, enabled: false });

  const report = useUsageReport({
    isAdmin,
    range,
    from: from || undefined,
    to: to || undefined,
    tzOffsetMin,
    keyId,
    userId,
    status: status === "all" ? undefined : status,
    limit: LIMIT,
    offset,
  });

  const updateFilters = () => {
    setNowMs(Date.now());
    setOffset(0);
  };

  const usageRange: UsageRange | undefined = range === "custom" ? undefined : range;
  const rangeMeta = usageRange ? RANGE_OPTIONS.find((o) => o.value === usageRange) : undefined;

  const requestsSeries = useMemo(() => {
    if (usageRange) {
      return buildRangeSeries(report.buckets, usageRange, tzOffsetMin, nowMs, "requests");
    }
    return report.buckets
      .filter((agg) => agg.group !== null)
      .map((agg) => ({ label: formatShortDate(agg.group ?? ""), value: agg.requests }));
  }, [usageRange, report.buckets, tzOffsetMin, nowMs]);

  const costSeries = useMemo(() => {
    if (usageRange) {
      return buildRangeSeries(report.buckets, usageRange, tzOffsetMin, nowMs, "cost");
    }
    return report.buckets
      .filter((agg) => agg.group !== null)
      .map((agg) => ({ label: formatShortDate(agg.group ?? ""), value: agg.cost }));
  }, [usageRange, report.buckets, tzOffsetMin, nowMs]);

  const tokensSeries = useMemo(() => {
    if (usageRange) {
      return buildRangeSeries(report.buckets, usageRange, tzOffsetMin, nowMs, "tokens");
    }
    return report.buckets
      .filter((agg) => agg.group !== null)
      .map((agg) => ({
        label: formatShortDate(agg.group ?? ""),
        value: agg.tokensIn + agg.tokensOut,
      }));
  }, [usageRange, report.buckets, tzOffsetMin, nowMs]);

  const modelSeries = useMemo(
    () =>
      buildModelCostSeries(report.byModel).map((datum, index) => ({
        ...datum,
        color: datum.isOther
          ? "hsl(var(--muted-foreground))"
          : (CHART_COLORS[index % CHART_COLORS.length] ?? "hsl(var(--primary))"),
      })),
    [report.byModel],
  );

  const tokenSplitSeries = useMemo(
    () =>
      buildTokenSplitSeries(report.buckets).map((datum, index) => ({
        ...datum,
        color: CHART_COLORS[index % CHART_COLORS.length] ?? "hsl(var(--primary))",
      })),
    [report.buckets],
  );

  const statusSeries = useMemo(
    () =>
      STATUS_ORDER.map((s) => ({
        label: s,
        value: report.byStatus.find((agg) => agg.group === s)?.requests ?? 0,
        color: STATUS_COLORS[s] ?? "hsl(var(--primary))",
      })),
    [report.byStatus],
  );

  const totalCost = useMemo(() => costSeries.reduce((s, d) => s + d.value, 0), [costSeries]);
  const totalRequests = useMemo(
    () => requestsSeries.reduce((s, d) => s + d.value, 0),
    [requestsSeries],
  );
  const totalTokens = useMemo(() => tokensSeries.reduce((s, d) => s + d.value, 0), [tokensSeries]);

  const rangeEdge = (value: string) => (value ? formatDateOnly(value) : "…");
  const periodLabel = usageRange
    ? (rangeMeta?.label ?? "Today")
    : from || to
      ? `${rangeEdge(from)} – ${rangeEdge(to)}`
      : "All time";
  const customRangeLabel = from || to ? `${from || "…"} – ${to || "…"}` : "Pick dates";

  const keys = keysQuery.data?.items ?? [];
  const users = usersQuery.data?.items ?? [];

  const metricTabs: ReadonlyArray<{
    id: AnalyticsMetric;
    label: string;
    icon: ReactNode;
    total: string;
    breakdownTitle: string;
  }> = [
    {
      id: "cost",
      label: "Spend",
      icon: <CircleDollarSign className="size-3.5" aria-hidden="true" />,
      total: formatUsdShort(totalCost),
      breakdownTitle: "By model",
    },
    {
      id: "requests",
      label: "Requests",
      icon: <Zap className="size-3.5" aria-hidden="true" />,
      total: formatNumber(totalRequests),
      breakdownTitle: "By status",
    },
    {
      id: "tokens",
      label: "Tokens",
      icon: <Coins className="size-3.5" aria-hidden="true" />,
      total: formatNumberCompact(totalTokens),
      breakdownTitle: "Input vs Output",
    },
  ];

  const activeTabMeta =
    metricTabs.find((t) => t.id === activeMetric) ?? (metricTabs[0] as (typeof metricTabs)[number]);

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Usage"
        badge={<HeaderPill>{periodLabel}</HeaderPill>}
        actions={
          <Select
            id="usage-range"
            aria-label="Time range"
            value={range}
            onChange={(e) => {
              setRange(e.target.value as UsageRange | "custom");
              updateFilters();
            }}
            className="h-8 w-36 text-xs"
          >
            {RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
            <option value="custom">Custom range</option>
          </Select>
        }
      />

      {/* Compact inline filter strip */}
      <div className="border-b border-border bg-card/40 px-4 py-2 md:px-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2">
          {range === "custom" ? (
            <Popover
              panel={RANGE_POPOVER_PANEL}
              panelLabel="Custom date range"
              triggerClassName={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-8 justify-start gap-1.5 font-normal",
              )}
              trigger={
                <>
                  <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{customRangeLabel}</span>
                </>
              }
            >
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="usage-from" className="text-xs">
                    From
                  </Label>
                  <Input
                    id="usage-from"
                    type="date"
                    value={from}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      updateFilters();
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="usage-to" className="text-xs">
                    To
                  </Label>
                  <Input
                    id="usage-to"
                    type="date"
                    value={to}
                    onChange={(e) => {
                      setTo(e.target.value);
                      updateFilters();
                    }}
                  />
                </div>
              </div>
            </Popover>
          ) : null}

          <Select
            id="usage-key"
            aria-label="Filter by API key"
            value={keyId === undefined ? "" : String(keyId)}
            onChange={(e) => {
              setKeyId(e.target.value === "" ? undefined : Number(e.target.value));
              updateFilters();
            }}
            className="h-8 w-44 text-xs"
          >
            <option value="">All API keys</option>
            {keys.map((k) => (
              <option key={k.id} value={String(k.id)}>
                {k.name}
              </option>
            ))}
          </Select>

          {isAdmin ? (
            <Select
              id="usage-user"
              aria-label="Filter by user"
              value={userId === undefined ? "" : String(userId)}
              onChange={(e) => {
                setUserId(e.target.value === "" ? undefined : Number(e.target.value));
                updateFilters();
              }}
              className="h-8 w-44 text-xs"
            >
              <option value="">All users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          ) : null}

          <Select
            id="usage-status"
            aria-label="Status filter"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setOffset(0);
            }}
            className="ml-auto h-8 w-36 text-xs"
          >
            <option value="all">All statuses</option>
            <option value="success">Success</option>
            <option value="error">Error</option>
            <option value="cached">Cached</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-4 py-5 md:px-6">
        {/* Unified Interactive Analytics Stage */}
        <section
          aria-label="Usage analytics"
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <div
            role="tablist"
            aria-label="Usage metric"
            className="grid grid-cols-3 divide-x divide-border border-b border-border"
          >
            {metricTabs.map((tab) => {
              const selected = tab.id === activeMetric;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveMetric(tab.id)}
                  className={cn(
                    "flex flex-col items-start px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected ? "bg-primary/10" : "hover:bg-muted/40",
                  )}
                >
                  <span
                    className={cn(
                      "flex items-center gap-1.5 text-xs font-medium",
                      selected ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    {tab.icon}
                    {tab.label}
                  </span>
                  <span className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                    {report.isLoading ? "…" : tab.total}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 divide-y divide-border xl:grid-cols-12 xl:divide-x xl:divide-y-0">
            {/* Trend BarChart */}
            <div className="p-4 xl:col-span-7">
              {report.isError ? (
                <ErrorState message={report.error?.message} onRetry={report.refetch} />
              ) : activeMetric === "cost" ? (
                <BarChart data={costSeries} height={200} formatValue={formatUsdShort} />
              ) : activeMetric === "requests" ? (
                <BarChart data={requestsSeries} height={200} formatValue={formatNumber} />
              ) : (
                <BarChart data={tokensSeries} height={200} formatValue={formatNumberCompact} />
              )}
            </div>

            {/* Matching Breakdown DonutChart */}
            <div className="flex flex-col justify-between p-4 xl:col-span-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  {activeTabMeta.breakdownTitle}
                </span>
              </div>
              {report.isError ? (
                <ErrorState message={report.error?.message} onRetry={report.refetch} />
              ) : activeMetric === "cost" ? (
                <DonutChart data={modelSeries} size={152} formatValue={formatUsdShort} />
              ) : activeMetric === "requests" ? (
                <DonutChart data={statusSeries} size={152} formatValue={formatNumber} />
              ) : (
                <DonutChart data={tokenSplitSeries} size={152} formatValue={formatNumberCompact} />
              )}
            </div>
          </div>
        </section>

        {/* Request Details Table */}
        <section
          aria-label="Request details"
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5">
            <span className="text-xs font-medium text-muted-foreground">Request details</span>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {formatNumber(report.total)} total
            </span>
          </div>

          {report.detailsLoading ? (
            <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
              Loading…
            </div>
          ) : report.detailsError ? (
            <div className="p-4">
              <ErrorState
                title="Failed to load request details"
                message={report.detailsError.message}
                onRetry={report.refetch}
              />
            </div>
          ) : report.details.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No requests found" />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead className="hidden sm:table-cell">Key</TableHead>
                      <TableHead>Model</TableHead>
                      <TableHead>Tokens</TableHead>
                      <TableHead>Spend</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="hidden md:table-cell">Latency</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.details.map((detail) => (
                      <TableRow key={detail.id}>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {isMobile
                            ? formatDateTimeShort(detail.createdAt)
                            : formatDateTime(detail.createdAt)}
                        </TableCell>
                        <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                          {detail.keyId ?? "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium">
                          {detail.model ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {formatNumber(detail.promptTokens)} / {formatNumber(detail.completionTokens)}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {formatUsd(detail.cost)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              detail.status === "success"
                                ? "success"
                                : detail.status === "cached"
                                  ? "secondary"
                                  : detail.status === "rejected"
                                    ? "outline"
                                    : "destructive"
                            }
                          >
                            {detail.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden text-xs tabular-nums text-muted-foreground md:table-cell">
                          {detail.latencyMs === null ? "—" : `${formatNumber(detail.latencyMs)}ms`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {report.total > LIMIT ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {offset + 1}–{offset + report.details.length} of {report.total}
                  </span>
                  <div className="flex gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7"
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - LIMIT))}
                    >
                      Prev
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7"
                      disabled={offset + LIMIT >= report.total}
                      onClick={() => setOffset(offset + LIMIT)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
