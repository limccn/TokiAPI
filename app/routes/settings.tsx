// /settings — Grouped Runtime Configuration Inspector (read-only, admin).
import { Gauge, Gift, Info, Shield } from "lucide-react";
import { useSettings } from "@/modules/settings/hooks/use-settings";
import type { RuntimeSettings } from "@/modules/settings/types";
import { formatUsd } from "@/lib/format";
import { HeaderPill, WorkbenchHeader } from "@/components/layout/workbench-header";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/states";

interface SettingEntry {
  key: string;
  value: string;
  badge?: "success" | "muted";
  description: string;
}

interface SettingGroup {
  title: string;
  icon: typeof Gauge;
  rows: SettingEntry[];
}

function buildGroups(settings: RuntimeSettings): SettingGroup[] {
  return [
    {
      title: "Gateway limits",
      icon: Gauge,
      rows: [
        {
          key: "default_cache_ttl",
          value: `${settings.cacheTtlSeconds}s`,
          description: "Default response cache TTL when enabled on a key.",
        },
        {
          key: "rate_limit_window",
          value: `${settings.rateLimitWindowSeconds}s`,
          description: "Fixed-window duration for per-key QPS rate limiting.",
        },
        {
          key: "usage_retention_days",
          value: `${settings.requestLogRetentionDays}d`,
          description: "Request log retention period before scheduled purge.",
        },
      ],
    },
    {
      title: "Onboarding bonuses",
      icon: Gift,
      rows: [
        {
          key: "signup_bonus_amount",
          value: formatUsd(settings.signupBonusAmount),
          description: "Credited after phone verification (0 disables).",
        },
        {
          key: "email_verify_bonus_amount",
          value: formatUsd(settings.emailVerifyBonusAmount),
          description: "Credited after email binding and verification.",
        },
        {
          key: "github_bind_bonus_amount",
          value: formatUsd(settings.githubBindBonusAmount),
          description: "Credited after linking a GitHub account.",
        },
      ],
    },
    {
      title: "Security & auth",
      icon: Shield,
      rows: [
        {
          key: "email_verification_enabled",
          value: settings.emailVerificationEnabled ? "enabled" : "disabled",
          badge: settings.emailVerificationEnabled ? "success" : "muted",
          description: "Controls outgoing verification emails and email bonus.",
        },
        {
          key: "email_account_admin_promotion_enabled",
          value: settings.emailAccountAdminPromotionEnabled ? "enabled" : "disabled",
          badge: settings.emailAccountAdminPromotionEnabled ? "success" : "muted",
          description: "Allows promoting email-registered accounts to admin.",
        },
      ],
    },
  ];
}

export default function SettingsPage() {
  const settingsQuery = useSettings();
  const settings = settingsQuery.data?.settings;

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader title="Settings" badge={<HeaderPill>Read-only</HeaderPill>} />

      <div className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-4 py-5 md:px-6">
        {settingsQuery.isLoading ? (
          <div className="rounded-lg border border-border bg-card py-12 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        ) : settingsQuery.isError ? (
          <div className="rounded-lg border border-border bg-card p-6">
            <ErrorState
              message={settingsQuery.error.message}
              onRetry={() => settingsQuery.refetch()}
            />
          </div>
        ) : settings ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {buildGroups(settings).map((group) => {
              const Icon = group.icon;
              return (
                <section
                  key={group.title}
                  className="overflow-hidden rounded-lg border border-border bg-card"
                >
                  <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
                    <Icon className="size-3.5 text-primary" aria-hidden="true" />
                    <h2 className="text-sm font-semibold tracking-tight">{group.title}</h2>
                  </div>
                  <div className="divide-y divide-border">
                    {group.rows.map((row) => (
                      <div key={row.key} className="flex items-start justify-between gap-4 px-4 py-3">
                        <div className="min-w-0 space-y-0.5">
                          <code className="block truncate font-mono text-xs font-medium text-foreground">
                            {row.key}
                          </code>
                          <p className="text-xs text-muted-foreground">{row.description}</p>
                        </div>
                        <div className="shrink-0">
                          {row.badge ? (
                            <Badge variant={row.badge}>{row.value}</Badge>
                          ) : (
                            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                              {row.value}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : null}

        <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span>Configured at deploy time via Wrangler environment variables.</span>
        </div>
      </div>
    </div>
  );
}
