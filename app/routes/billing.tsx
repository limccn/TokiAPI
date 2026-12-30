// /billing — Asymmetric Billing & Ledger Workbench.
// Left (8/12 for admin, full-width for member): Balance + Transactions KPI strip + Ledger table.
// Right (4/12 for admin): Sticky Balance Adjustment panel alongside the ledger.
import { useState, type FormEvent } from "react";
import { CreditCard, SlidersHorizontal, Wallet } from "lucide-react";
import { z } from "zod";
import { useSession } from "@/hooks/use-session";
import { useIsMobile } from "@/hooks/use-media-query";
import { useUsers } from "@/modules/users/hooks/use-users";
import { useAdjustBalance } from "@/modules/users/hooks/use-adjust-balance";
import { useMeTransactions } from "@/modules/billing/hooks/use-me-transactions";
import type { BalanceTxType, TransactionItem } from "@/modules/billing/types";
import type { UserResponse } from "@/modules/users/types";
import { formatDateTime, formatDateTimeShort, formatNumber, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HeaderPill, WorkbenchHeader } from "@/components/layout/workbench-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState } from "@/components/ui/states";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PAGE_SIZE = 20;

const adjustFormSchema = z.object({
  userId: z.string().min(1, "Select a user"),
  amount: z.coerce
    .number("Enter a number")
    .refine((v) => v !== 0, { message: "Amount must not be zero" }),
  note: z.string().max(500, "Max 500 characters").optional(),
});

type TypeFilter = "all" | BalanceTxType;

function typeBadgeVariant(type: BalanceTxType): "success" | "secondary" | "destructive" {
  if (
    type === "recharge" ||
    type === "signup_bonus" ||
    type === "email_verify_bonus" ||
    type === "github_bind_bonus"
  ) {
    return "success";
  }
  if (type === "usage") {
    return "destructive";
  }
  return "secondary";
}

function AmountCell({ amount }: { amount: number }) {
  const positive = amount > 0;
  return (
    <span className={cn("tabular-nums", positive ? "text-success" : "text-foreground")}>
      {positive ? "+" : ""}
      {formatUsd(amount)}
    </span>
  );
}

export default function BillingPage() {
  const { user } = useSession();
  const isAdmin = user?.role === "admin";
  const isMobile = useIsMobile();

  const usersQuery = useUsers(isAdmin ? { limit: 100 } : { limit: 1, enabled: false });

  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const adjustBalance = useAdjustBalance();

  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [offset, setOffset] = useState(0);
  const transactionsQuery = useMeTransactions({
    ...(typeFilter !== "all" ? { type: typeFilter } : {}),
    limit: PAGE_SIZE,
    offset,
  });

  const switchTypeFilter = (next: TypeFilter) => {
    setTypeFilter(next);
    setOffset(0);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrors({});
    const parsed = adjustFormSchema.safeParse({
      userId,
      amount,
      note: note.length > 0 ? note : undefined,
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0] ?? "root"), i.message])),
      );
      return;
    }
    try {
      await adjustBalance.mutateAsync({
        id: parsed.data.userId,
        amount: parsed.data.amount,
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
      });
      setAmount("");
      setNote("");
    } catch {
      // Displayed inline in form
    }
  };

  const users = usersQuery.data?.items ?? [];
  const selectedUser = users.find((u: UserResponse) => u.id === userId);
  const items: TransactionItem[] = transactionsQuery.data?.items ?? [];
  const total = transactionsQuery.data?.total ?? 0;

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Billing"
        badge={<HeaderPill>{formatNumber(total)}</HeaderPill>}
        actions={
          <Select
            id="billing-type"
            aria-label="Filter transaction type"
            value={typeFilter}
            onChange={(e) => switchTypeFilter(e.target.value as TypeFilter)}
            className="h-8 w-40 text-xs"
          >
            <option value="all">All types</option>
            <option value="recharge">Recharge</option>
            <option value="usage">Usage</option>
            <option value="adjust">Adjustment</option>
            <option value="signup_bonus">Signup bonus</option>
            <option value="email_verify_bonus">Email bound bonus</option>
            <option value="github_bind_bonus">GitHub linked bonus</option>
          </Select>
        }
      />

      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 md:px-6">
        <div className={cn("grid grid-cols-1 gap-4", isAdmin && "lg:grid-cols-12")}>
          {/* Main Ledger Column */}
          <div className={cn("space-y-4", isAdmin && "lg:col-span-8")}>
            <section
              aria-label="Account balance summary"
              className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0"
            >
              <div className="px-4 py-3.5">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Wallet className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Balance</span>
                </div>
                <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
                  {user?.balance === null || user?.balance === undefined
                    ? "—"
                    : formatUsd(user.balance)}
                </p>
              </div>
              <div className="px-4 py-3.5">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CreditCard className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Transactions</span>
                </div>
                <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
                  {formatNumber(total)}
                </p>
              </div>
            </section>

            <section
              aria-label="Transactions"
              className="overflow-hidden rounded-lg border border-border bg-card"
            >
              <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5">
                <span className="text-xs font-medium text-muted-foreground">Transactions</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {formatNumber(total)} total
                </span>
              </div>

              {transactionsQuery.isLoading ? (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">Loading…</div>
              ) : transactionsQuery.isError ? (
                <div className="p-4">
                  <ErrorState
                    message={transactionsQuery.error.message}
                    onRetry={() => transactionsQuery.refetch()}
                  />
                </div>
              ) : items.length === 0 ? (
                <div className="p-4">
                  <EmptyState title="No transactions yet" />
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Time</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Amount</TableHead>
                          <TableHead>Note</TableHead>
                          <TableHead className="hidden sm:table-cell">Request</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {items.map((tx) => (
                          <TableRow key={tx.id}>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                              {isMobile
                                ? formatDateTimeShort(tx.createdAt)
                                : formatDateTime(tx.createdAt)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={typeBadgeVariant(tx.type)}>{tx.type}</Badge>
                            </TableCell>
                            <TableCell className="font-medium">
                              <AmountCell amount={tx.amount} />
                            </TableCell>
                            <TableCell className="max-w-52 truncate text-muted-foreground">
                              {tx.note ?? "—"}
                            </TableCell>
                            <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                              {tx.refRequestId ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {total > PAGE_SIZE ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                      <span className="tabular-nums">
                        {offset + 1}–{offset + items.length} of {total}
                      </span>
                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7"
                          disabled={offset === 0}
                          onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                        >
                          Prev
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7"
                          disabled={offset + PAGE_SIZE >= total}
                          onClick={() => setOffset(offset + PAGE_SIZE)}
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

          {/* Sticky Admin Adjustment Column */}
          {isAdmin ? (
            <aside className="lg:col-span-4">
              <div className="overflow-hidden rounded-lg border border-border bg-card lg:sticky lg:top-16">
                <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
                  <SlidersHorizontal className="size-3.5 text-primary" aria-hidden="true" />
                  <h2 className="text-sm font-semibold tracking-tight">Adjust balance</h2>
                </div>
                <form onSubmit={handleSubmit} className="space-y-3.5 p-4" noValidate>
                  {adjustBalance.error?.message ? (
                    <p
                      role="alert"
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {adjustBalance.error.message}
                    </p>
                  ) : null}
                  {adjustBalance.data ? (
                    <p
                      role="status"
                      className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-xs text-success"
                    >
                      New balance {formatUsd(adjustBalance.data.balance)}
                    </p>
                  ) : null}

                  <div className="space-y-1.5">
                    <Label htmlFor="billing-user" className="text-xs">
                      User
                    </Label>
                    <Select
                      id="billing-user"
                      value={userId}
                      onChange={(e) => setUserId(e.target.value)}
                      aria-invalid={errors.userId !== undefined}
                    >
                      <option value="">Select user…</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </option>
                      ))}
                    </Select>
                    {errors.userId ? (
                      <p className="text-xs text-destructive">{errors.userId}</p>
                    ) : null}
                  </div>

                  {selectedUser ? (
                    <div className="flex items-center justify-between rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-xs">
                      <span className="truncate text-muted-foreground">{selectedUser.name}</span>
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {formatUsd(selectedUser.balance)}
                      </span>
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <Label htmlFor="billing-amount" className="text-xs">
                      Amount (USD)
                    </Label>
                    <Input
                      id="billing-amount"
                      type="number"
                      step="any"
                      placeholder="10 or -5"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      aria-invalid={errors.amount !== undefined}
                    />
                    {errors.amount ? (
                      <p className="text-xs text-destructive">{errors.amount}</p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="billing-note" className="text-xs">
                      Note
                    </Label>
                    <Input
                      id="billing-note"
                      placeholder="Optional"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      aria-invalid={errors.note !== undefined}
                    />
                    {errors.note ? <p className="text-xs text-destructive">{errors.note}</p> : null}
                  </div>

                  <Button type="submit" size="sm" className="w-full" disabled={adjustBalance.isPending}>
                    {adjustBalance.isPending ? "Applying…" : "Apply adjustment"}
                  </Button>
                </form>
              </div>
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}
