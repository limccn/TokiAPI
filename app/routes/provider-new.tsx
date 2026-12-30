// /providers/new — 3-step Interactive Add Provider Wizard + Sticky Live Summary Rail.
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Layers,
  Plug,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { WorkbenchHeader } from "@/components/layout/workbench-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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

type WizardStep = 1 | 2 | 3;

const STEPS: ReadonlyArray<{
  readonly id: WizardStep;
  readonly label: string;
  readonly icon: typeof Layers;
}> = [
  { id: 1, label: "Vendor template", icon: Layers },
  { id: 2, label: "Connection & models", icon: Plug },
  { id: 3, label: "Routing & advanced", icon: SlidersHorizontal },
];

const ADVANCED_ERROR_KEYS = new Set([
  "priority",
  "routeGroup",
  "weight",
  "authMode",
  "apiKeysPool",
  "upstreamTimeoutMs",
  "httpOptionsText",
  "thinkingMode",
  "reasoningRoundtrip",
]);

export default function ProviderNewPage() {
  const navigate = useNavigate();
  const createProvider = useCreateProvider();
  const presetsQuery = useProviderPresets();

  const [step, setStep] = useState<WizardStep>(1);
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
      const errorKeys = Object.keys(parsed.errors);
      const hasBasicError = errorKeys.some((k) => !ADVANCED_ERROR_KEYS.has(k));
      setStep(hasBasicError ? 2 : 3);
      return;
    }
    try {
      const created = await createProvider.mutateAsync({ ...parsed.data, enabled: true });
      void navigate(`/providers/${created.provider.id}`);
    } catch {
      // Displayed via FormError
    }
  };

  const authHeaderPreview =
    form.type === "gemini"
      ? "x-goog-api-key"
      : form.type === "anthropic"
        ? "x-api-key + anthropic-version"
        : "Authorization: Bearer";

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Add provider"
        backTo="/providers"
        backLabel="Back to Providers"
        actions={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void navigate("/providers")}
            disabled={isBusy}
          >
            Cancel
          </Button>
        }
      />

      {/* Flush 3-step wizard navigation bar */}
      <div className="border-b border-border bg-card/40 px-4 py-2 md:px-6">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-1 overflow-x-auto">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const completed = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => setStep(s.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary/15 text-primary"
                    : completed
                      ? "text-foreground hover:bg-muted/70"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-4 items-center justify-center rounded-full font-mono text-xs",
                    active
                      ? "bg-primary text-primary-foreground"
                      : completed
                        ? "bg-success/20 text-success"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {s.id}
                </span>
                <Icon className="size-3.5" aria-hidden="true" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 md:px-6">
        <form onSubmit={handleSubmit} className="space-y-4 pb-12" noValidate>
          <FormError message={createProvider.error?.message} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left 8 cols: Focused active wizard step */}
            <div className="lg:col-span-8">
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="flex items-center justify-between border-b border-border/60 px-5 py-3">
                  <h2 className="text-sm font-semibold tracking-tight">
                    {STEPS.find((s) => s.id === step)?.label}
                  </h2>
                  <span className="font-mono text-xs text-muted-foreground">Step {step} / 3</span>
                </div>

                <div className="space-y-4 p-5">
                  {step === 1 ? (
                    <VendorPresetPicker
                      presets={presets}
                      selectedPresetId={form.preset}
                      onApply={handleApplyPreset}
                      layout="spacious"
                    />
                  ) : step === 2 ? (
                    <ProviderBasicsFields
                      value={form}
                      onChange={patch}
                      errors={errors}
                      apiKeyMode={{ kind: "create" }}
                      editing={false}
                      suggestedModels={selectedPreset?.suggestedModels}
                    />
                  ) : (
                    <ProviderAdvancedFields value={form} onChange={patch} errors={errors} />
                  )}
                </div>

                {/* Wizard step footer */}
                <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-5 py-3">
                  <div>
                    {step > 1 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setStep((s) => (s > 1 ? ((s - 1) as WizardStep) : s))}
                        disabled={isBusy}
                      >
                        <ArrowLeft className="size-3.5" aria-hidden="true" />
                        Back
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {step === 1 ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setStep(2)}
                      >
                        Next
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    ) : step === 2 ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setStep(3)}
                          disabled={isBusy}
                        >
                          Advanced
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button type="submit" size="sm" disabled={isBusy}>
                          {isBusy ? "Creating…" : "Create provider"}
                        </Button>
                      </>
                    ) : (
                      <Button type="submit" size="sm" disabled={isBusy}>
                        {isBusy ? "Creating…" : "Create provider"}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right 4 cols: Sticky live summary rail */}
            <aside className="lg:col-span-4">
              <div className="sticky top-16 overflow-hidden rounded-lg border border-border bg-card">
                <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
                  <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                  <h2 className="text-sm font-semibold tracking-tight">Summary</h2>
                </div>
                <div className="space-y-3 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Type</span>
                    <Badge variant="outline">{form.type}</Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Auth</span>
                    <code className="font-mono text-foreground">{authHeaderPreview}</code>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Priority / Group</span>
                    <span className="font-mono text-foreground">
                      P{form.priority} / {form.routeGroup || "default"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Weight / Timeout</span>
                    <span className="font-mono text-foreground tabular-nums">
                      w={form.weight} / {form.upstreamTimeoutMs || "60000"}ms
                    </span>
                  </div>
                  <div className="space-y-1 pt-1">
                    <span className="text-muted-foreground">Base URL</span>
                    <p className="break-all rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground">
                      {form.baseUrl || "—"}
                    </p>
                  </div>
                  {selectedPreset ? (
                    <div className="flex items-center gap-1.5 pt-1 text-xs text-success">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{selectedPreset.label}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            </aside>
          </div>
        </form>
      </div>
    </div>
  );
}
