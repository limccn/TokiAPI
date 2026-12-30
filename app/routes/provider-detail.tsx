// /providers/:id — Provider 独立三 Tab 工作台（Wave 3.5，替代 Edit basics / Edit advanced / Test connection 弹窗）。
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Download, Pencil, SlidersHorizontal, Trash2, Zap } from "lucide-react";
import { PageContainer } from "@/components/layout/page-container";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Switch } from "@/components/ui/switch";
import { useProviders } from "@/modules/providers/hooks/use-providers";
import { useUpdateProvider } from "@/modules/providers/hooks/use-update-provider";
import { useDeleteProvider } from "@/modules/providers/hooks/use-delete-provider";
import { useResetCircuit } from "@/modules/providers/hooks/use-reset-circuit";
import { useFetchProviderModels } from "@/modules/providers/hooks/use-fetch-provider-models";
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
    <PageContainer>
      <div className="mb-3">
        <Link
          to="/providers"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Providers
        </Link>
      </div>

      <PageHeader
        title={provider.name}
        description={provider.baseUrl}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{provider.type}</Badge>
            {provider.preset ? <Badge variant="muted">{provider.preset}</Badge> : null}
            <Badge variant="muted">
              P{provider.priority} · {provider.routeGroup}
            </Badge>
            {provider.circuitBroken ? (
              <div className="flex items-center gap-1">
                <Badge variant="destructive">circuit open ({provider.circuitReason})</Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={resetCircuit.isPending}
                  onClick={() => resetCircuit.mutate(provider.id)}
                >
                  Reset circuit
                </Button>
              </div>
            ) : null}
            <Switch
              checked={provider.enabled}
              onCheckedChange={(next) => updateProvider.mutate({ id: provider.id, enabled: next })}
              aria-label={provider.enabled ? `Disable ${provider.name}` : `Enable ${provider.name}`}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete
            </Button>
          </div>
        }
      />

      {/* 三 Tab 导航 */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-border pb-3">
        <Button
          type="button"
          size="sm"
          variant={activeTab === "basics" ? "default" : "outline"}
          onClick={() => setTab("basics")}
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          Basics &amp; Models
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "advanced" ? "default" : "outline"}
          onClick={() => setTab("advanced")}
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          Routing, GeoIP &amp; Advanced
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "test" ? "default" : "outline"}
          onClick={() => setTab("test")}
        >
          <Zap className="size-3.5" aria-hidden="true" />
          Diagnostics &amp; Test
        </Button>
      </div>

      {activeTab === "basics" ? (
        <BasicsTab key={`basics-${provider.id}`} provider={provider} />
      ) : activeTab === "advanced" ? (
        <AdvancedTab key={`adv-${provider.id}`} provider={provider} />
      ) : (
        <ProviderDiagnosticsPanel provider={provider} active={activeTab === "test"} />
      )}

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen} title="Delete provider">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Delete provider <strong>{provider.name}</strong>? Requests referencing its models will
            fail until the models are re-routed.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteProvider.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteProvider.isPending}
              onClick={async () => {
                await deleteProvider.mutateAsync(provider.id);
                void navigate("/providers");
              }}
            >
              {deleteProvider.isPending ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Dialog>
    </PageContainer>
  );
}

function BasicsTab({ provider }: { provider: ProviderResponse }) {
  const updateProvider = useUpdateProvider();
  const fetchModels = useFetchProviderModels();

  const [form, setForm] = useState<ProviderFormState>(() => providerToForm(provider));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [editingKey, setEditingKey] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);

  const patch = (next: Partial<ProviderFormState>) => {
    setSavedBanner(false);
    setForm((prev) => ({ ...prev, ...next }));
  };

  const handleFetchModels = async () => {
    try {
      const res = await fetchModels.mutateAsync(provider.id);
      setFetchedModels(res.models.slice(0, 40));
    } catch {
      // 错误展示在下方
    }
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
      // 错误由 FormError 展示
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Basics &amp; Model Mappings</CardTitle>
          <CardDescription>
            Update endpoint URL, credentials, protocol faces, and model mappings. Only basics fields
            are submitted.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={fetchModels.isPending}
          onClick={() => void handleFetchModels()}
        >
          <Download className="size-3.5" aria-hidden="true" />
          {fetchModels.isPending ? "Fetching…" : "Fetch upstream /models"}
        </Button>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <FormError message={updateProvider.error?.message ?? fetchModels.error?.message} />
          {savedBanner ? (
            <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              Basics saved.
            </p>
          ) : null}
          <ProviderBasicsFields
            value={form}
            onChange={patch}
            errors={errors}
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
            suggestedModels={fetchedModels.length > 0 ? fetchedModels : undefined}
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
        <CardTitle>Routing, Outbound GeoIP &amp; Advanced Options</CardTitle>
        <CardDescription>
          Configure priority tier, route group, outbound GeoIP/identity headers, and timeout. Only
          advanced fields are submitted.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <FormError message={updateProvider.error?.message} />
          {savedBanner ? (
            <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              Advanced options saved.
            </p>
          ) : null}
          <ProviderAdvancedFields value={form} onChange={patch} errors={errors} />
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
