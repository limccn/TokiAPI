// /providers — 上游 Provider 管理（M6 6.3，admin）：
// CRUD 表格；models 映射以 textarea 行格式 `内部名=上游名` 编辑。
//
// 批次 N（2026-09-21）把这一页的弹窗从「一个大 Edit」拆成「三个各管一段」：
//   Pencil            → Edit basics（name/type/baseUrl/apiKey/models）
//   SlidersHorizontal → Edit advanced（httpOptions/weight/thinkingMode/reasoningRoundtrip/timeout）
//   Zap               → Test connection（三条协议直连探测，见 components/provider-test-dialog.tsx）
//   Add provider      → **不拆**（裁决 D13）：新建只有一个入口，不存在「只想改一个字段」的场景。
// 表单规则与文本互转已移入 modules/providers/form.ts（三处入口共用一份，避免漂移）。
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Pencil, Plus, RefreshCw, Search, SlidersHorizontal, Trash2, Zap } from "lucide-react";
import { useProviders } from "@/modules/providers/hooks/use-providers";
import {
  useProviderBalances,
  useSyncProviderBalances,
} from "@/modules/providers/hooks/use-provider-balances";
import { useUpdateProvider } from "@/modules/providers/hooks/use-update-provider";
import { useDeleteProvider } from "@/modules/providers/hooks/use-delete-provider";
import { useResetCircuit } from "@/modules/providers/hooks/use-reset-circuit";
import { hasHttpOptions } from "@/modules/providers/form";
import type { ProviderResponse } from "@/modules/providers/types";
import { ApiKeyMask } from "@/modules/providers/components/api-key-mask";
import { VendorIcon } from "@/modules/providers/components/vendor-icon";
import { formatDateTime } from "@/lib/format";
import { PageContainer } from "@/components/layout/page-container";
import { HeaderPill, WorkbenchHeader } from "@/components/layout/workbench-header";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { ErrorState, EmptyState } from "@/components/ui/states";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * 当前打开的弹窗。**判别联合而非若干布尔**：后者能表达「basics 和 advanced 同时打开」，
 * 而那会让两个弹窗的字段一起写库、并且 DOM 里出现两个 `id="dialog-title"`
 * （Dialog 原语的 aria-labelledby 指向固定 id）。联合类型让这种状态根本无法构造。
 */
type DialogState = { kind: "none" } | { kind: "delete"; provider: ProviderResponse };

/** 每页条数（批次 L，2026-09-21 用户裁决「下方列表做好分页，每页显示 20 条」）。 */
const PAGE_SIZE = 20;

export default function ProvidersPage() {
  const navigate = useNavigate();
  const providersQuery = useProviders();
  const balancesQuery = useProviderBalances();
  const syncBalances = useSyncProviderBalances();
  const updateProvider = useUpdateProvider();
  const deleteProvider = useDeleteProvider();
  const resetCircuit = useResetCircuit();

  const balances = balancesQuery.data?.items ?? {};

  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const closeDialog = () => setDialog({ kind: "none" });
  // 关闭时才清（打开时不覆盖）—— 否则 Dialog 的 onOpenChange(false) 与已设的 provider 会打架
  const handleOpenChange = (open: boolean) => {
    if (!open) {
      closeDialog();
    }
  };

  const items = providersQuery.data?.items ?? [];
  const enabledCount = items.filter((p) => p.enabled).length;
  const brokenCount = items.filter((p) => p.circuitBroken).length;

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled" | "broken">("all");
  const query = search.trim().toLowerCase();
  const filtered = items.filter((p) => {
    if (statusFilter === "enabled" && !p.enabled) return false;
    if (statusFilter === "disabled" && p.enabled) return false;
    if (statusFilter === "broken" && !p.circuitBroken) return false;
    if (!query) return true;
    return (
      p.name.toLowerCase().includes(query) ||
      p.baseUrl.toLowerCase().includes(query) ||
      p.apiKeyMasked.toLowerCase().includes(query)
    );
  });

  // 分页（批次 L，2026-09-21 用户裁决）：前端内存分页 —— useProviders 一次返回全部
  // （GET /api/providers 无 limit/offset 参数，返回体也不带 total），过滤同样是内存的，
  // 故页码与切片都跟着 filtered 走。clamp 而非回写 state：搜索后总数变少时越界页会被钳到末页，
  // 不回写就少一次渲染，也不会在输入过程中产生「先归零再跳末页」的抖动。
  const [page, setPage] = useState(0);
  const maxPage = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const safePage = Math.min(page, maxPage);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Providers"
        badge={
          <HeaderPill>
            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
            {enabledCount}/{items.length}
          </HeaderPill>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={syncBalances.isPending}
              onClick={() => syncBalances.mutate()}
            >
              <RefreshCw
                className={syncBalances.isPending ? "animate-spin" : undefined}
                aria-hidden="true"
              />
              {syncBalances.isPending ? "Syncing…" : "Sync balances"}
            </Button>
            <Button size="sm" onClick={() => void navigate("/providers/new")}>
              <Plus aria-hidden="true" />
              Add provider
            </Button>
          </>
        }
      />

      {/* Inline filter & search bar */}
      <div className="border-b border-border bg-card/40 px-4 py-2 md:px-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filter providers by status"
            className="inline-flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5"
          >
            {(
              [
                { id: "all", label: `All (${items.length})` },
                { id: "enabled", label: `Enabled (${enabledCount})` },
                { id: "disabled", label: `Disabled (${items.length - enabledCount})` },
                ...(brokenCount > 0 ? [{ id: "broken" as const, label: `Circuit open (${brokenCount})` }] : []),
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={statusFilter === opt.id}
                onClick={() => {
                  setStatusFilter(opt.id);
                  setPage(0);
                }}
                className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                  statusFilter === opt.id
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {items.length > 0 ? (
            <div className="relative w-full sm:w-56">
              <Search
                className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="providers-search"
                name="providers-search"
                aria-label="Search providers"
                className="h-8 pl-8 text-xs"
                placeholder="Search name, URL, key…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
            </div>
          ) : null}
        </div>
      </div>

      <PageContainer>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {syncBalances.isError ? (
            <div className="p-6 pb-0">
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {syncBalances.error.message}
              </p>
            </div>
          ) : syncBalances.data ? (
            <div className="p-6 pb-0">
              <p
                role="status"
                className="rounded-md border border-muted bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
              >
                Synced {syncBalances.data.synced} balances
                {syncBalances.data.failed > 0 ? ` (${syncBalances.data.failed} failed)` : ""}.
              </p>
            </div>
          ) : null}
          {providersQuery.isLoading ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
              Loading…
            </div>
          ) : providersQuery.isError ? (
            <div className="p-6">
              <ErrorState message={providersQuery.error.message} onRetry={() => providersQuery.refetch()} />
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title={items.length === 0 ? "No providers yet" : "No providers match"}
                description={
                  items.length === 0 ? "Add an upstream provider to start routing requests." : undefined
                }
              />
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="hidden sm:table-cell">Type</TableHead>
                    <TableHead>Base URL</TableHead>
                    <TableHead>Key</TableHead>
                    <TableHead className="hidden md:table-cell">Created</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((provider) => (
                    <TableRow key={provider.id}>
                      <TableCell className="font-medium">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <VendorIcon
                              preset={provider.preset}
                              baseUrl={provider.baseUrl}
                              type={provider.type}
                            />
                            <Link
                              to={`/providers/${provider.id}`}
                              className="hover:text-primary hover:underline"
                            >
                              {provider.name}
                            </Link>
                            {provider.preset ? (
                              <Badge variant="muted" className="text-xs">
                                {provider.preset}
                              </Badge>
                            ) : null}
                          </div>
                          {(() => {
                            const entry = balances[String(provider.id)];
                            if (!entry || !entry.supported) return null;
                            if (!entry.ok) {
                              return (
                                <div className="pl-8 text-[11px] text-muted-foreground" title={entry.error}>
                                  Balance error
                                </div>
                              );
                            }
                            if (entry.balance === null || entry.balance === undefined) return null;
                            const currency = entry.currency ?? "USD";
                            const isLow = currency === "USD" && entry.balance < 5;
                            return (
                              <div
                                className={`flex items-center gap-1.5 whitespace-nowrap pl-8 font-mono text-xs ${
                                  isLow
                                    ? "font-semibold text-destructive"
                                    : "text-muted-foreground"
                                }`}
                                title={entry.details}
                              >
                                <span>
                                  {currency} {entry.balance.toFixed(2)}
                                </span>
                                {isLow ? (
                                  <Badge variant="destructive" className="h-4 px-1 text-[10px]">
                                    Low
                                  </Badge>
                                ) : null}
                              </div>
                            );
                          })()}
                        </div>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="outline">{provider.type}</Badge>
                          <Badge variant="muted" className="font-mono text-xs">
                            P{provider.priority} {provider.routeGroup}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-48 truncate text-muted-foreground" title={provider.baseUrl}>
                        {provider.baseUrl}
                      </TableCell>
                      <TableCell>
                        {/* 空串（= 未配置上游密钥）渲染成明确标记，不是看着像掩码的 `****`：
                            迁移后 prod 的 10/10 行都是这一态，见 api-key-mask.tsx 文件头 */}
                        <code className="font-mono text-xs text-muted-foreground">
                          <ApiKeyMask masked={provider.apiKeyMasked} />
                        </code>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">
                        {formatDateTime(provider.createdAt)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={provider.enabled ? "success" : "muted"}>
                            {provider.enabled ? "enabled" : "disabled"}
                          </Badge>
                          {provider.circuitBroken ? (
                            <div className="flex items-center gap-1">
                              <Badge variant="destructive" title={`Circuit open since ${provider.circuitReason}`}>
                                circuit open ({provider.circuitReason})
                              </Badge>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 px-2 text-xs"
                                disabled={resetCircuit.isPending}
                                onClick={() => resetCircuit.mutate(provider.id)}
                              >
                                Reset
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        {/* 五个控件一行：启用开关 + 三个弹窗入口 + 删除。
                            gap-1（而非原先的 gap-2）是给新增的两个图标按钮腾位 —— 表头列宽
                            在窄屏本就靠 Table 的 overflow-auto 兜底，但间距不收紧会让
                            Actions 列在 1440 档也明显撑宽。 */}
                        <div className="flex items-center justify-end gap-1">
                          <Switch
                            checked={provider.enabled}
                            onCheckedChange={(next) =>
                              updateProvider.mutate({ id: provider.id, enabled: next })
                            }
                            aria-label={
                              provider.enabled
                                ? `Disable ${provider.name}`
                                : `Enable ${provider.name}`
                            }
                            title={provider.enabled ? "Disable provider" : "Enable provider"}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => void navigate(`/providers/${provider.id}`)}
                            aria-label={`Edit basics for ${provider.name}`}
                            title="Edit basics"
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => void navigate(`/providers/${provider.id}?tab=advanced`)}
                            aria-label={`Edit advanced options for ${provider.name}`}
                            title={
                              hasHttpOptions(provider.httpOptions)
                                ? "Edit advanced options (HTTP options configured)"
                                : "Edit advanced options"
                            }
                          >
                            <SlidersHorizontal aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => void navigate(`/providers/${provider.id}?tab=test`)}
                            aria-label={`Test connection for ${provider.name}`}
                            title="Test connection"
                          >
                            <Zap aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDialog({ kind: "delete", provider })}
                            aria-label={`Delete ${provider.name}`}
                            title="Delete"
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {/* 分页条：与 users 的邀请码卡、billing 的流水表同一范式（Showing X–Y of Z + Prev/Next）。
                  仅当超过一页才渲染 —— 条数不足时挂一条恒「Showing 1–N of N」+ 两个禁用按钮是噪音。 */}
              {filtered.length > PAGE_SIZE ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-6 pb-6">
                  <span className="text-sm text-muted-foreground">
                    Showing {safePage * PAGE_SIZE + 1}–{safePage * PAGE_SIZE + pageItems.length} of{" "}
                    {filtered.length}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safePage === 0}
                      onClick={() => setPage(safePage - 1)}
                    >
                      Prev
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safePage >= maxPage}
                      onClick={() => setPage(safePage + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={dialog.kind === "delete"}
        onOpenChange={handleOpenChange}
        title="Delete provider"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Delete provider{" "}
            <strong>{dialog.kind === "delete" ? dialog.provider.name : ""}</strong>? Requests
            referencing its models will fail until the models are re-routed.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={closeDialog} disabled={deleteProvider.isPending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteProvider.isPending}
              onClick={() => {
                if (dialog.kind === "delete") {
                  deleteProvider.mutate(dialog.provider.id, { onSuccess: closeDialog });
                }
              }}
            >
              {deleteProvider.isPending ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Dialog>
      </PageContainer>
    </div>
  );
}
