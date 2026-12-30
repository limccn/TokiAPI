// cc-switch 风格分组厂商预设选择器（Wave 3：12-29-provider-vendor-presets）。
// 按 Global / Aggregator / China / Fallback 分组浏览，同厂商支持切换接入方式与 CN/Global 区域；
// 含动态模板字段（如 CF AI Gateway）时实时展开为标准 baseUrl + type + httpOptions。
import { useMemo, useState } from "react";
import { AlertTriangle, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ProviderPresetArchive } from "../types";
import { expandPresetTemplate, presetToFormFill, type ProviderFormState } from "../form";
import { VendorIcon } from "./vendor-icon";

type CategoryTab = "all" | "global" | "aggregator" | "china" | "fallback" | "custom";

const CATEGORY_TABS: Array<{ id: CategoryTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "global", label: "Global" },
  { id: "aggregator", label: "Aggregator" },
  { id: "china", label: "China" },
  { id: "fallback", label: "Fallback" },
  { id: "custom", label: "Custom / Self-host" },
];

const AUTH_MODE_LABELS: Record<string, string> = {
  api_key: "API Key",
  subscription_key: "Subscription",
  copilot_oauth: "Copilot OAuth",
  oauth_passthrough: "OAuth",
  gateway: "Gateway",
};

export interface VendorPresetPickerProps {
  presets: readonly ProviderPresetArchive[];
  selectedPresetId: string;
  onApply: (patch: Partial<ProviderFormState>, preset: ProviderPresetArchive | null) => void;
  /** full-page 工作台用 spacious（3 列展开无小滚动框）；默认 compact。 */
  layout?: "compact" | "spacious";
}

export function VendorPresetPicker({
  presets,
  selectedPresetId,
  onApply,
  layout = "compact",
}: VendorPresetPickerProps) {
  const [category, setCategory] = useState<CategoryTab>("all");
  const [search, setSearch] = useState("");
  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});

  const selectedPreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? null,
    [presets, selectedPresetId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presets.filter((p) => {
      if (category !== "all" && p.category !== category) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        p.label.toLowerCase().includes(q) ||
        p.vendorLabel.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [presets, category, search]);

  const handleSelect = (preset: ProviderPresetArchive) => {
    if (preset.status === "planned") {
      return;
    }
    if (preset.templateFields && preset.templateFields.length > 0) {
      const defaults: Record<string, string> = {};
      for (const f of preset.templateFields) {
        if (f.defaultValue !== undefined) {
          defaults[f.key] = f.defaultValue;
        }
      }
      setTemplateValues(defaults);
      onApply(expandPresetTemplate(preset, defaults), preset);
      return;
    }
    setTemplateValues({});
    onApply(presetToFormFill(preset), preset);
  };

  const handleTemplateFieldChange = (key: string, value: string) => {
    if (!selectedPreset) {
      return;
    }
    const next = { ...templateValues, [key]: value };
    setTemplateValues(next);
    onApply(expandPresetTemplate(selectedPreset, next), selectedPreset);
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
      {selectedPreset ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => {
              setTemplateValues({});
              onApply({ preset: "" }, null);
            }}
          >
            Clear selection
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {CATEGORY_TABS.map((tab) => (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={category === tab.id ? "default" : "outline"}
              className="h-7 px-2.5 text-xs"
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <div className="relative min-w-36 flex-1">
          <Search
            className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Filter vendor templates"
            className="h-7 pl-8 text-xs"
            placeholder="Search vendor…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div
        className={
          layout === "spacious"
            ? "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
            : "grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2"
        }
      >
        {filtered.map((preset) => {
          const isSelected = preset.id === selectedPresetId;
          const isPlanned = preset.status === "planned";
          return (
            <button
              key={preset.id}
              type="button"
              disabled={isPlanned}
              onClick={() => handleSelect(preset)}
              className={`flex flex-col items-start gap-1 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                isSelected
                  ? "border-primary bg-primary/10"
                  : isPlanned
                    ? "cursor-not-allowed border-border/50 bg-muted/40 opacity-60"
                    : "border-border bg-background hover:border-primary/50 hover:bg-muted/40"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <VendorIcon
                    vendor={preset.vendor}
                    preset={preset.id}
                    baseUrl={preset.baseUrl}
                    type={preset.providerType}
                  />
                  <span className="truncate font-medium">{preset.label}</span>
                </div>
                {isPlanned ? (
                  <Badge variant="muted" className="shrink-0 text-xs">
                    Phase 2
                  </Badge>
                ) : preset.status === "beta" ? (
                  <Badge variant="outline" className="shrink-0 text-xs">
                    Beta
                  </Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1 pl-8">
                <Badge variant="outline" className="text-xs">
                  {AUTH_MODE_LABELS[preset.authMode] ?? preset.authMode}
                </Badge>
                {preset.category === "china" ? (
                  <Badge variant="muted" className="text-xs">
                    {preset.region === "cn" ? "CN" : "Global"}
                  </Badge>
                ) : null}
              </div>
            </button>
          );
        })}

        {/* 其他上游（自定义 OpenAI / Anthropic / Gemini / 私有部署） */}
        {category === "all" || category === "custom" ? (
          <button
            type="button"
            onClick={() => {
              setTemplateValues({});
              onApply(
                {
                  preset: "",
                  type: "custom",
                  baseUrl: "",
                  authMode: "api_key",
                  protocolsText: JSON.stringify({ chat: { policy: "verbatim" } }, null, 2),
                },
                null,
              );
            }}
            className={`flex flex-col items-start gap-1 rounded-md border border-dashed px-2.5 py-2 text-left text-xs transition-colors ${
              selectedPresetId === ""
                ? "border-primary bg-primary/5"
                : "border-border bg-background hover:border-primary/50 hover:bg-muted/40"
            }`}
          >
            <div className="flex w-full items-center gap-2">
              <VendorIcon vendor="other" />
              <span className="font-medium">Custom / Self-host</span>
            </div>
          </button>
        ) : null}
      </div>

      {selectedPreset?.templateFields && selectedPreset.templateFields.length > 0 ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-2.5">
          <p className="text-xs font-medium">{selectedPreset.vendorLabel} template parameters</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {selectedPreset.templateFields.map((field) => (
              <div key={field.key} className="space-y-1">
                <Label htmlFor={`tpl-${field.key}`} className="text-xs">
                  {field.label}
                </Label>
                {field.kind === "select" && field.options ? (
                  <Select
                    id={`tpl-${field.key}`}
                    value={templateValues[field.key] ?? field.defaultValue ?? ""}
                    onChange={(e) => handleTemplateFieldChange(field.key, e.target.value)}
                  >
                    {field.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id={`tpl-${field.key}`}
                    type={field.kind === "secret" ? "password" : "text"}
                    placeholder={field.placeholder}
                    value={templateValues[field.key] ?? ""}
                    onChange={(e) => handleTemplateFieldChange(field.key, e.target.value)}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {selectedPreset?.riskNotice ? (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{selectedPreset.riskNotice}</span>
        </div>
      ) : null}
    </div>
  );
}
