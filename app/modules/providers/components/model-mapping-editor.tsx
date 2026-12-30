// Enhanced Model Mapping Editor:
// - Server fetch (/api/providers/:id/fetch-models or /api/providers/fetch-models-preview)
// - One-click quick-set (Auto-match gateway, Add all, Clear)
// - Interactive quick-add model tags (Fetched / Suggested / Gateway models)
// - Key-value rows with dropdown selection (Internal = gateway models, Upstream = fetched/suggested) + Custom input fallback
import { useMemo, useState } from "react";
import {
  Check,
  Download,
  List,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useModels } from "@/modules/models/hooks/use-models";
import {
  useFetchProviderModels,
  useFetchProviderModelsPreview,
  type FetchModelsPreviewInput,
} from "../hooks/use-fetch-provider-models";

interface ModelRow {
  internal: string;
  upstream: string;
}

function parseLinesToRows(text: string): ModelRow[] {
  const rows: ModelRow[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    if (line.includes("=")) {
      const [key, ...rest] = line.split("=");
      rows.push({ internal: (key ?? "").trim(), upstream: rest.join("=").trim() });
    } else {
      rows.push({ internal: line, upstream: line });
    }
  }
  return rows;
}

function rowsToText(rows: ModelRow[]): string {
  return rows
    .filter((r) => r.internal.trim().length > 0 || r.upstream.trim().length > 0)
    .map((r) => {
      const i = r.internal.trim();
      const u = r.upstream.trim() || i;
      return `${i}=${u}`;
    })
    .join("\n");
}

const CUSTOM_SENTINEL = "__custom__";

/** Dropdown selector backed by known options with seamless toggle to free-text input. */
function ModelComboCell({
  ariaLabel,
  placeholder,
  value,
  options,
  onChange,
}: {
  ariaLabel: string;
  placeholder: string;
  value: string;
  options: readonly string[];
  onChange: (next: string) => void;
}) {
  const isKnown = value === "" || options.includes(value);
  const [customMode, setCustomMode] = useState(!isKnown);

  const showSelect = options.length > 0 && !customMode && isKnown;

  if (showSelect) {
    return (
      <Select
        aria-label={ariaLabel}
        className="h-8 min-w-0 flex-1 font-mono text-xs"
        value={value}
        onChange={(e) => {
          if (e.target.value === CUSTOM_SENTINEL) {
            setCustomMode(true);
            return;
          }
          onChange(e.target.value);
        }}
      >
        <option value="">{placeholder}</option>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
        <option value={CUSTOM_SENTINEL}>Custom ID…</option>
      </Select>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <Input
        aria-label={ariaLabel}
        placeholder={placeholder}
        className="h-8 min-w-0 flex-1 font-mono text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {options.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
          title="Switch to dropdown"
          aria-label={`Switch ${ariaLabel} to dropdown`}
          onClick={() => {
            setCustomMode(false);
            if (!options.includes(value)) {
              onChange("");
            }
          }}
        >
          <List className="size-3.5" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

export interface ModelMappingEditorProps {
  value: string;
  onChange: (nextText: string) => void;
  error?: string;
  editing: boolean;
  /** Saved provider ID (enables POST /api/providers/:id/fetch-models). */
  providerId?: number;
  /** Unsaved provider credentials (enables POST /api/providers/fetch-models-preview). */
  previewConfig?: FetchModelsPreviewInput;
  suggestedModels?: readonly string[];
}

export function ModelMappingEditor({
  value,
  onChange,
  error,
  editing,
  providerId,
  previewConfig,
  suggestedModels,
}: ModelMappingEditorProps) {
  const [mode, setMode] = useState<"rows" | "bulk">("rows");
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [tagSearch, setTagSearch] = useState("");
  const [tagSource, setTagSource] = useState<"upstream" | "gateway">("upstream");

  const modelsQuery = useModels();
  const fetchSaved = useFetchProviderModels();
  const fetchPreview = useFetchProviderModelsPreview();

  const gatewayModels = useMemo(
    () => (modelsQuery.data?.items ?? []).map((m) => m.model).sort(),
    [modelsQuery.data?.items],
  );

  const upstreamOptions = useMemo(() => {
    const merged = new Set<string>();
    for (const m of fetchedModels) merged.add(m);
    if (suggestedModels) {
      for (const m of suggestedModels) merged.add(m);
    }
    return Array.from(merged);
  }, [fetchedModels, suggestedModels]);

  const rows = useMemo(() => parseLinesToRows(value), [value]);
  const mappedInternalSet = useMemo(() => new Set(rows.map((r) => r.internal)), [rows]);
  const mappedUpstreamSet = useMemo(() => new Set(rows.map((r) => r.upstream)), [rows]);

  const isFetching = fetchSaved.isPending || fetchPreview.isPending;
  const fetchError = fetchSaved.error?.message ?? fetchPreview.error?.message;
  const canFetchPreview =
    previewConfig !== undefined &&
    previewConfig.baseUrl.trim().length > 0 &&
    previewConfig.apiKey.trim().length > 0;
  const canFetch = providerId !== undefined || canFetchPreview;

  const handleFetchFromServer = async () => {
    try {
      if (providerId !== undefined) {
        const res = await fetchSaved.mutateAsync(providerId);
        setFetchedModels(res.models);
        setTagSource("upstream");
      } else if (previewConfig && canFetchPreview) {
        const res = await fetchPreview.mutateAsync(previewConfig);
        setFetchedModels(res.models);
        setTagSource("upstream");
      }
    } catch {
      // Displayed via fetchError
    }
  };

  const toggleModelTag = (modelId: string) => {
    if (mappedInternalSet.has(modelId) || mappedUpstreamSet.has(modelId)) {
      const next = rows.filter((r) => r.internal !== modelId && r.upstream !== modelId);
      onChange(rowsToText(next));
      return;
    }
    const bare = modelId.includes("/") ? modelId.slice(modelId.indexOf("/") + 1) : modelId;
    const internal = gatewayModels.includes(bare) ? bare : modelId;
    const next = [...rows, { internal, upstream: modelId }];
    onChange(rowsToText(next));
  };

  const handleAddAllUpstream = () => {
    const existing = new Set(rows.map((r) => r.internal));
    const additions: ModelRow[] = [];
    for (const up of upstreamOptions.slice(0, 40)) {
      const bare = up.includes("/") ? up.slice(up.indexOf("/") + 1) : up;
      const internal = gatewayModels.includes(bare) ? bare : up;
      if (!existing.has(internal)) {
        existing.add(internal);
        additions.push({ internal, upstream: up });
      }
    }
    if (additions.length > 0) {
      onChange(rowsToText([...rows, ...additions]));
    }
  };

  /** Auto-match registered gateway models against fetched/suggested upstream models. */
  const handleAutoMatchGateway = () => {
    if (upstreamOptions.length === 0 || gatewayModels.length === 0) return;
    const existing = new Set(rows.map((r) => r.internal));
    const additions: ModelRow[] = [];
    for (const gw of gatewayModels) {
      if (existing.has(gw)) continue;
      const exact = upstreamOptions.find(
        (u) => u === gw || u.toLowerCase().endsWith(`/${gw.toLowerCase()}`),
      );
      if (exact) {
        existing.add(gw);
        additions.push({ internal: gw, upstream: exact });
      }
    }
    if (additions.length > 0) {
      onChange(rowsToText([...rows, ...additions]));
    }
  };

  const updateRow = (index: number, patch: Partial<ModelRow>) => {
    const next = rows.map((r, i) => (i === index ? { ...r, ...patch } : r));
    onChange(rowsToText(next));
  };

  const removeRow = (index: number) => {
    const next = rows.filter((_, i) => i !== index);
    onChange(rowsToText(next));
  };

  const addRow = () => {
    const defaultInternal = gatewayModels.find((m) => !mappedInternalSet.has(m)) ?? "";
    const defaultUpstream =
      upstreamOptions.find((u) => u === defaultInternal || u.endsWith(`/${defaultInternal}`)) ??
      defaultInternal;
    onChange(rowsToText([...rows, { internal: defaultInternal, upstream: defaultUpstream }]));
  };

  const activeTags = tagSource === "upstream" && upstreamOptions.length > 0 ? upstreamOptions : gatewayModels;
  const normalizedTagQuery = tagSearch.trim().toLowerCase();
  const visibleTags = normalizedTagQuery
    ? activeTags.filter((m) => m.toLowerCase().includes(normalizedTagQuery)).slice(0, 32)
    : activeTags.slice(0, 24);

  return (
    <div className="space-y-3">
      {/* Header bar: Label + Server Fetch + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="provider-models">Model mapping</Label>
          <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums text-muted-foreground">
            {rows.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            disabled={!canFetch || isFetching}
            title={
              canFetch
                ? "Fetch available model IDs from upstream /models"
                : "Enter Base URL and API key first"
            }
            onClick={() => void handleFetchFromServer()}
          >
            {isFetching ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-3.5" aria-hidden="true" />
            )}
            {isFetching ? "Fetching…" : "Fetch models"}
          </Button>

          <div
            role="group"
            aria-label="Mapping editor mode"
            className="inline-flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5"
          >
            <button
              type="button"
              aria-pressed={mode === "rows"}
              onClick={() => setMode("rows")}
              className={`rounded-sm px-2 py-0.5 text-xs font-medium transition-colors ${
                mode === "rows"
                  ? "bg-primary/20 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              Rows
            </button>
            <button
              type="button"
              aria-pressed={mode === "bulk"}
              onClick={() => setMode("bulk")}
              className={`rounded-sm px-2 py-0.5 text-xs font-medium transition-colors ${
                mode === "bulk"
                  ? "bg-primary/20 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              Bulk text
            </button>
          </div>
        </div>
      </div>

      {fetchError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {fetchError}
        </p>
      ) : null}

      {/* Quick-set actions + Quick-add model tags */}
      <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {upstreamOptions.length > 0 ? (
              <div
                role="group"
                aria-label="Tag source"
                className="inline-flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={tagSource === "upstream"}
                  onClick={() => setTagSource("upstream")}
                  className={`rounded-sm px-2 py-0.5 text-xs font-medium transition-colors ${
                    tagSource === "upstream"
                      ? "bg-primary/20 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Upstream ({upstreamOptions.length})
                </button>
                <button
                  type="button"
                  aria-pressed={tagSource === "gateway"}
                  onClick={() => setTagSource("gateway")}
                  className={`rounded-sm px-2 py-0.5 text-xs font-medium transition-colors ${
                    tagSource === "gateway"
                      ? "bg-primary/20 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Gateway ({gatewayModels.length})
                </button>
              </div>
            ) : (
              <span className="text-xs font-medium text-muted-foreground">Quick add</span>
            )}

            {upstreamOptions.length > 0 ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-xs"
                  onClick={handleAutoMatchGateway}
                  title="Auto-map gateway models matching fetched upstream IDs"
                >
                  <Wand2 className="size-3" aria-hidden="true" />
                  Auto-match
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-xs"
                  onClick={handleAddAllUpstream}
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  Add all
                </Button>
              </>
            ) : null}

            {rows.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
                onClick={() => onChange("")}
              >
                Clear
              </Button>
            ) : null}
          </div>

          {activeTags.length > 12 ? (
            <div className="relative w-40">
              <Search
                className="absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Filter model tags"
                className="h-6 pl-6 text-xs"
                placeholder="Filter tags…"
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
              />
            </div>
          ) : null}
        </div>

        {visibleTags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {visibleTags.map((m) => {
              const added = mappedInternalSet.has(m) || mappedUpstreamSet.has(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleModelTag(m)}
                  className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-xs transition-colors ${
                    added
                      ? "border-primary/40 bg-primary/15 text-primary"
                      : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  }`}
                >
                  {added ? (
                    <Check className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <Plus className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>{m}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No matching models.</p>
        )}
      </div>

      {/* Mapping editor body: Key-value rows (with dropdowns) or Bulk text */}
      {mode === "bulk" ? (
        <Textarea
          id="provider-models"
          rows={5}
          className="font-mono text-xs"
          placeholder={"gpt-5.6-sol=gpt-5.6-sol\nclaude-sonnet-5\ngemini-2.5-pro"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error !== undefined}
        />
      ) : (
        <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
          {rows.length > 0 ? (
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2 text-xs text-muted-foreground">
              <span>Internal (gateway)</span>
              <span className="w-3" />
              <span>Upstream model ID</span>
              <span className="w-8" />
            </div>
          ) : null}

          {rows.length === 0 ? (
            <p className="py-2 text-center text-xs text-muted-foreground">
              Click a tag above or add a row to map models.
            </p>
          ) : (
            rows.map((row, idx) => (
              <div
                key={idx}
                className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2"
              >
                <ModelComboCell
                  ariaLabel={`Internal model ${idx + 1}`}
                  placeholder="Select gateway model…"
                  value={row.internal}
                  options={gatewayModels}
                  onChange={(next) =>
                    updateRow(idx, {
                      internal: next,
                      ...(row.upstream === "" || row.upstream === row.internal
                        ? { upstream: next }
                        : {}),
                    })
                  }
                />
                <span className="font-mono text-xs text-muted-foreground">=</span>
                <ModelComboCell
                  ariaLabel={`Upstream model ${idx + 1}`}
                  placeholder="Select or type upstream ID…"
                  value={row.upstream}
                  options={upstreamOptions}
                  onChange={(next) => updateRow(idx, { upstream: next })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  onClick={() => removeRow(idx)}
                  aria-label={`Remove mapping row ${idx + 1}`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))
          )}

          <div className="flex items-center justify-between pt-1">
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={addRow}>
              <Plus className="size-3.5" aria-hidden="true" />
              Add row
            </Button>
            {rows.length > 0 ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Pencil className="size-3" aria-hidden="true" />
                Pick from dropdown or choose Custom ID
              </span>
            ) : null}
          </div>
        </div>
      )}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {editing ? (
        <p className="text-xs text-muted-foreground">Leave empty to keep the current mapping.</p>
      ) : null}
    </div>
  );
}
