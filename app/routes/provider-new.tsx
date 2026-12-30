// /providers/new — Add Provider 全页双栏创建工作台（Wave 3.5，替代拥挤的 Add provider 弹窗）。
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, CheckCircle2, ShieldCheck } from "lucide-react";
import { PageContainer } from "@/components/layout/page-container";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCreateProvider } from "@/modules/providers/hooks/use-create-provider";
import { useProviderPresets } from "@/modules/providers/hooks/use-provider-presets";
import {
  emptyProviderForm,
  parseCreateForm,
  type FieldErrors,
  type ProviderFormState,
} from "@/modules/providers/form";
import type { ProviderPresetArchive } from "@/modules/providers/types";
import {
  FormError,
  ProviderAdvancedFields,
  ProviderBasicsFields,
} from "@/modules/providers/components/provider-fields";
import { VendorPresetPicker } from "@/modules/providers/components/vendor-preset-picker";

export default function ProviderNewPage() {
  const navigate = useNavigate();
  const createProvider = useCreateProvider();
  const presetsQuery = useProviderPresets();

  const [form, setForm] = useState(emptyProviderForm);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [selectedPreset, setSelectedPreset] = useState<ProviderPresetArchive | null>(null);

  const patch = (next: Partial<ProviderFormState>) => setForm((prev) => ({ ...prev, ...next }));
  const presets = presetsQuery.data?.items ?? [];
  const isBusy = createProvider.isPending;

  const handleApplyPreset = (
    nextPatch: Partial<ProviderFormState>,
    preset: ProviderPresetArchive | null,
  ) => {
    setSelectedPreset(preset);
    patch(nextPatch);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrors({});
    const parsed = parseCreateForm(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    try {
      const created = await createProvider.mutateAsync({ ...parsed.data, enabled: true });
      void navigate(`/providers/${created.provider.id}`);
    } catch {
      // 错误由顶部 FormError 展示
    }
  };

  const authHeaderPreview =
    form.type === "gemini"
      ? "x-goog-api-key"
      : form.type === "anthropic"
        ? "x-api-key + anthropic-version"
        : "Authorization: Bearer";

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
        title="Add provider"
        description="Configure an upstream AI provider using a vendor template or custom protocol settings."
      />

      <form onSubmit={handleSubmit} className="space-y-6 pb-16" noValidate>
        <FormError message={createProvider.error?.message} />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* 左栏（8/12）：三张清晰分区卡片 */}
          <div className="space-y-6 lg:col-span-8">
            <Card>
              <CardHeader>
                <CardTitle>1. Vendor Template</CardTitle>
                <CardDescription>
                  Pick a vendor preset to prefill endpoints and recommended models, or skip to
                  configure manually.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <VendorPresetPicker
                  presets={presets}
                  selectedPresetId={form.preset}
                  onApply={handleApplyPreset}
                  layout="spacious"
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>2. Connection &amp; Models</CardTitle>
                <CardDescription>
                  API keys are encrypted at rest with AES-GCM and never shown again after saving.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ProviderBasicsFields
                  value={form}
                  onChange={patch}
                  errors={errors}
                  apiKeyMode={{ kind: "create" }}
                  editing={false}
                  suggestedModels={selectedPreset?.suggestedModels}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>3. Routing, GeoIP &amp; Advanced</CardTitle>
                <CardDescription>
                  Configure priority tiers, failover group, outbound GeoIP header policy, and model
                  tuning.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ProviderAdvancedFields value={form} onChange={patch} errors={errors} />
              </CardContent>
            </Card>
          </div>

          {/* 右栏（4/12）：Sticky 实时配置摘要 */}
          <div className="lg:col-span-4">
            <div className="sticky top-6 space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                    Configuration Summary
                  </CardTitle>
                  <CardDescription>Live preview of how requests will route</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Type</span>
                    <Badge variant="outline">{form.type}</Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Auth Header</span>
                    <code className="font-mono text-xs">{authHeaderPreview}</code>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Priority / Group</span>
                    <span className="font-mono text-xs">
                      P{form.priority} · {form.routeGroup || "default"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Weight / Timeout</span>
                    <span className="font-mono text-xs">
                      w={form.weight} · {form.upstreamTimeoutMs || "60000"}ms
                    </span>
                  </div>
                  <div className="space-y-1 pt-1">
                    <span className="text-xs text-muted-foreground">Target Base URL</span>
                    <p className="break-all rounded bg-muted/50 px-2 py-1.5 font-mono text-xs">
                      {form.baseUrl || "— not set yet —"}
                    </p>
                  </div>
                  {selectedPreset ? (
                    <div className="flex items-center gap-1.5 pt-1 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Template: {selectedPreset.label}</span>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void navigate("/providers")}
                  disabled={isBusy}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isBusy}>
                  {isBusy ? "Creating…" : "Create provider"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </form>
    </PageContainer>
  );
}
