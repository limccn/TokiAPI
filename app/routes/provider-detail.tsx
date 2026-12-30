// /providers/:id — Provider 独立三 Tab 工作台（Wave 3.5，替代 Edit basics / Edit advanced / Test connection 弹窗）。
import { useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Pencil, SlidersHorizontal, Trash2, Zap } from "lucide-react";
import { PageContainer } from "@/components/layout/page-container";
import { HeaderPill, WorkbenchHeader } from "@/components/layout/workbench-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Switch } from "@/components/ui/switch";
import { useProviders } from "@/modules/providers/hooks/use-providers";
import { useUpdateProvider } from "@/modules/providers/hooks/use-update-provider";
import { useDeleteProvider } from "@/modules/providers/hooks/use-delete-provider";
import { useResetCircuit } from "@/modules/providers/hooks/use-reset-circuit";
import {
  parseAdvancedUpdate,
  parseBasicsUpdate,
  providerToForm,
  type FieldErrors,
  type ProviderFormState,
} from "@/modules/providers/form";
import type { ProviderResponse } from "@/modules/providers/types";
import {
  FormError,
  ProviderAdvancedFields,
  ProviderBasicsFields,
} from "@/modules/providers/components/provider-fields";
import { ProviderDiagnosticsPanel } from "@/modules/providers/components/provider-diagnostics-panel";
import { VendorIcon } from "@/modules/providers/components/vendor-icon";

type DetailTab = "basics" | "advanced" | "test";

function resolveTab(raw: string | null): DetailTab {
  if (raw === "advanced" || raw === "test") {
    return raw;
  }
  return "basics";
}

export default function ProviderDetailPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const providersQuery = useProviders();
  const updateProvider = useUpdateProvider();
  const deleteProvider = useDeleteProvider();
  const resetCircuit = useResetCircuit();

  const [deleteOpen, setDeleteOpen] = useState(false);

  const numericId = Number(id);
  const provider =
    Number.isInteger(numericId) && numericId > 0
      ? (providersQuery.data?.items.find((p) => p.id === numericId) ?? null)
      : null;

  const activeTab = resolveTab(searchParams.get("tab"));
  const setTab = (next: DetailTab) => {
    setSearchParams(next === "basics" ? {} : { tab: next }, { replace: true });
  };

  if (providersQuery.isLoading) {
    return (
      <PageContainer>
        <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
          Loading provider…
        </div>
      </PageContainer>
    );
  }

  if (providersQuery.isError) {
    return (
      <PageContainer>
        <ErrorState
          message={providersQuery.error.message}
          onRetry={() => void providersQuery.refetch()}
        />
      </PageContainer>
    );
  }

  if (!provider) {
    return (
      <PageContainer>
        <EmptyState
          title="Provider not found"
          description="This provider does not exist or has been deleted."
        />
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={() => void navigate("/providers")}>
            Back to Providers
          </Button>
        </div>
      </PageContainer>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title={provider.name}
        backTo="/providers"
        backLabel="Back to Providers"
        badge={
          <>
            <VendorIcon
              preset={provider.preset}
              baseUrl={provider.baseUrl}
              type={provider.type}
              size="sm"
            />
            <Badge variant="outline">{provider.type}</Badge>
            {provider.preset ? <Badge variant="muted">{provider.preset}</Badge> : null}
            <HeaderPill>
              P{provider.priority} {provider.routeGroup}
            </HeaderPill>
            {provider.circuitBroken ? (
              <div className="flex items-center gap-1">
                <Badge variant="destructive">circuit open ({provider.circuitReason})</Badge>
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
          </>
        }
        actions={
          <>
            <Switch
              checked={provider.enabled}
              onCheckedChange={(next) => updateProvider.mutate({ id: provider.id, enabled: next })}
              aria-label={provider.enabled ? `Disable ${provider.name}` : `Enable ${provider.name}`}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-destructive"
              aria-label={`Delete ${provider.name}`}
              title="Delete provider"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </>
        }
      />
      {/* Flush sub-header tab bar */}
      <div className="border-b border-border bg-card/40 px-4 md:px-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Provider sections" className="flex items-center gap-1">
            {(
              [
                { id: "basics", label: "Basics & models", icon: Pencil },
                { id: "advanced", label: "Routing & advanced", icon: SlidersHorizontal },
                { id: "test", label: "Diagnostics", icon: Zap },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setTab(tab.id)}
                  className={`-mb-px inline-flex items-center gap-1.5 border-b px-3 py-2.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <code
            className="hidden max-w-sm truncate font-mono text-xs text-muted-foreground md:inline"
            title={provider.baseUrl}
          >
            {provider.baseUrl}
          </code>
        </div>
      </div>

      <PageContainer>

      {activeTab === "basics" ? (
        <BasicsTab key={`basics-${provider.id}`} provider={provider} />
      ) : activeTab === "advanced" ? (
        <AdvancedTab key={`adv-${provider.id}`} provider={provider} />
      ) : (
        <ProviderDiagnosticsPanel provider={provider} active={activeTab === "test"} />
      )}

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete provider"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteProvider.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteProvider.isPending}
              onClick={async () => {
                await deleteProvider.mutateAsync(provider.id);
                void navigate("/providers");
              }}
            >
              {deleteProvider.isPending ? "Deleting…" : "Delete"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Delete provider <strong className="text-foreground">{provider.name}</strong>? Requests
          referencing its models will fail until re-routed.
        </p>
      </Dialog>
      </PageContainer>
    </div>
  );
}

function BasicsTab({ provider }: { provider: ProviderResponse }) {
  const updateProvider = useUpdateProvider();

  const [form, setForm] = useState<ProviderFormState>(() => providerToForm(provider));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [editingKey, setEditingKey] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  const patch = (next: Partial<ProviderFormState>) => {
    setSavedBanner(false);
    setForm((prev) => ({ ...prev, ...next }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrors({});
    setSavedBanner(false);
    const parsed = parseBasicsUpdate(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    try {
      await updateProvider.mutateAsync({ id: provider.id, ...parsed.data });
      setEditingKey(false);
      setForm((prev) => ({ ...prev, apiKey: "", clearProtocols: false }));
      setSavedBanner(true);
    } catch {
      // Displayed via FormError
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connection &amp; models</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <FormError message={updateProvider.error?.message} />
          {savedBanner ? (
            <p className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
              Basics saved.
            </p>
          ) : null}
          <ProviderBasicsFields
            value={form}
            onChange={patch}
            errors={errors}
            providerId={provider.id}
            apiKeyMode={
              editingKey
                ? {
                    kind: "editing",
                    onCancel: () => {
                      setEditingKey(false);
                      patch({ apiKey: "" });
                    },
                  }
                : {
                    kind: "locked",
                    masked: provider.apiKeyMasked,
                    onEdit: () => setEditingKey(true),
                  }
            }
            editing={true}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={updateProvider.isPending}>
              {updateProvider.isPending ? "Saving…" : "Save basics"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function AdvancedTab({ provider }: { provider: ProviderResponse }) {
  const updateProvider = useUpdateProvider();
  const [form, setForm] = useState<ProviderFormState>(() => providerToForm(provider));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [savedBanner, setSavedBanner] = useState(false);

  const patch = (next: Partial<ProviderFormState>) => {
    setSavedBanner(false);
    setForm((prev) => ({ ...prev, ...next }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrors({});
    setSavedBanner(false);
    const parsed = parseAdvancedUpdate(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    try {
      await updateProvider.mutateAsync({ id: provider.id, ...parsed.data });
      setSavedBanner(true);
    } catch {
      // 错误由 FormError 展示
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Routing &amp; advanced</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <FormError message={updateProvider.error?.message} />
          {savedBanner ? (
            <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              Advanced options saved.
            </p>
          ) : null}
          <ProviderAdvancedFields
            value={form}
            onChange={patch}
            errors={errors}
            apiKeysPoolCount={provider.apiKeysPoolCount}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={updateProvider.isPending}>
              {updateProvider.isPending ? "Saving…" : "Save advanced"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
