// 结构化模型映射编辑器（Wave 2）：键值行模式 ↔ 批量文本模式（支持同名简写与推荐模型快捷填入）。
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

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

export interface ModelMappingEditorProps {
  value: string;
  onChange: (nextText: string) => void;
  error?: string;
  editing: boolean;
  suggestedModels?: readonly string[];
}

export function ModelMappingEditor({
  value,
  onChange,
  error,
  editing,
  suggestedModels,
}: ModelMappingEditorProps) {
  const [mode, setMode] = useState<"bulk" | "rows">("bulk");
  const rows = parseLinesToRows(value);

  const appendSuggested = (modelId: string) => {
    const existing = new Set(rows.map((r) => r.internal));
    if (existing.has(modelId)) {
      return;
    }
    const next = value.trim().length > 0 ? `${value.trimEnd()}\n${modelId}=${modelId}` : `${modelId}=${modelId}`;
    onChange(next);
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
    const next = [...rows, { internal: "", upstream: "" }];
    onChange(rowsToText(next));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="provider-models">Model mapping</Label>
        <div className="flex gap-1">
          <Button
            type="button"
            size="sm"
            variant={mode === "bulk" ? "default" : "outline"}
            className="h-6 px-2 text-xs"
            onClick={() => setMode("bulk")}
          >
            Bulk text
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "rows" ? "default" : "outline"}
            className="h-6 px-2 text-xs"
            onClick={() => setMode("rows")}
          >
            Key-value rows
          </Button>
        </div>
      </div>

      {suggestedModels && suggestedModels.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Quick add:</span>
          {suggestedModels.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => appendSuggested(m)}
              className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] hover:border-primary hover:bg-primary/10"
            >
              + {m}
            </button>
          ))}
        </div>
      ) : null}

      {mode === "bulk" ? (
        <Textarea
          id="provider-models"
          rows={4}
          className="font-mono text-xs"
          placeholder={"gpt-4o=gpt-4o-2024-11-20\nclaude-sonnet-4-5\ngemini-2.5-pro"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error !== undefined}
        />
      ) : (
        <div className="space-y-2 rounded-md border border-border p-2">
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">No mappings yet.</p>
          ) : (
            rows.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  aria-label={`Internal model ${idx + 1}`}
                  placeholder="internal name"
                  className="h-8 font-mono text-xs"
                  value={row.internal}
                  onChange={(e) => updateRow(idx, { internal: e.target.value })}
                />
                <span className="text-xs text-muted-foreground">=</span>
                <Input
                  aria-label={`Upstream model ${idx + 1}`}
                  placeholder="upstream name"
                  className="h-8 font-mono text-xs"
                  value={row.upstream}
                  onChange={(e) => updateRow(idx, { upstream: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0"
                  onClick={() => removeRow(idx)}
                  aria-label="Remove mapping row"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))
          )}
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={addRow}>
            <Plus className="size-3.5" aria-hidden="true" />
            Add row
          </Button>
        </div>
      )}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        Supports <code>internal=upstream</code> or shorthand <code>model-name</code> (same-name
        mapping). Lines starting with <code>#</code> are ignored.
        {editing ? " Leave empty to keep the current mapping." : ""}
      </p>
    </div>
  );
}
