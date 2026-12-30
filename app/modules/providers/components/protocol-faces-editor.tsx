// 用户友好的可视化 Protocol Faces 编辑器（替代原始 JSON textarea，保留 Raw JSON 高级模式）。
import { useState } from "react";
import { ChevronDown, ChevronRight, Code2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type FaceKey = "chat" | "messages" | "responses" | "embeddings" | "completions" | "systemone";

interface FaceConfig {
  policy?: "verbatim" | "convert";
  baseUrl?: string;
}

const FACE_META: ReadonlyArray<{
  key: FaceKey;
  title: string;
  defaultPolicy: "verbatim" | "convert";
}> = [
  { key: "chat", title: "Chat Completions", defaultPolicy: "verbatim" },
  { key: "messages", title: "Anthropic Messages", defaultPolicy: "verbatim" },
  { key: "responses", title: "OpenAI Responses", defaultPolicy: "convert" },
  { key: "embeddings", title: "Embeddings", defaultPolicy: "convert" },
  { key: "completions", title: "Legacy Completions", defaultPolicy: "convert" },
  { key: "systemone", title: "Decision Model (System One)", defaultPolicy: "verbatim" },
];

function safeParseFaces(text: string): Partial<Record<FaceKey, FaceConfig>> {
  const trimmed = text.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Partial<Record<FaceKey, FaceConfig>>;
    }
  } catch {
    // 语法错误留给 Raw JSON 模式展示
  }
  return {};
}

function serializeFaces(faces: Partial<Record<FaceKey, FaceConfig>>): string {
  const clean: Record<string, FaceConfig> = {};
  for (const meta of FACE_META) {
    const entry = faces[meta.key];
    if (!entry) continue;
    clean[meta.key] = {
      policy: entry.policy ?? meta.defaultPolicy,
      ...(entry.baseUrl && entry.baseUrl.trim().length > 0
        ? { baseUrl: entry.baseUrl.trim() }
        : {}),
    };
  }
  return Object.keys(clean).length === 0 ? "" : JSON.stringify(clean, null, 2);
}

export interface ProtocolFacesEditorProps {
  value: string;
  onChange: (nextText: string) => void;
  error?: string;
}

export function ProtocolFacesEditor({ value, onChange, error }: ProtocolFacesEditorProps) {
  const [rawMode, setRawMode] = useState(false);
  const [expandedUrl, setExpandedUrl] = useState<Record<string, boolean>>({});
  const faces = safeParseFaces(value);

  const updateFaces = (next: Partial<Record<FaceKey, FaceConfig>>) => {
    onChange(serializeFaces(next));
  };

  const toggleFace = (key: FaceKey, enabled: boolean, defaultPolicy: "verbatim" | "convert") => {
    const next = { ...faces };
    if (enabled) {
      next[key] = { policy: defaultPolicy };
    } else {
      delete next[key];
    }
    updateFaces(next);
  };

  const setPolicy = (key: FaceKey, policy: "verbatim" | "convert") => {
    const current = faces[key];
    if (!current) return;
    updateFaces({ ...faces, [key]: { ...current, policy } });
  };

  const setBaseUrl = (key: FaceKey, baseUrl: string) => {
    const current = faces[key];
    if (!current) return;
    updateFaces({ ...faces, [key]: { ...current, baseUrl: baseUrl || undefined } });
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/15 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="text-sm font-medium">Supported Protocols</Label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1.5 px-2.5 text-xs"
          onClick={() => setRawMode((v) => !v)}
        >
          <Code2 className="size-3.5" aria-hidden="true" />
          {rawMode ? "Visual view" : "Raw JSON"}
        </Button>
      </div>

      {rawMode ? (
        <Textarea
          id="provider-protocols"
          rows={6}
          className="font-mono text-xs"
          placeholder={JSON.stringify(
            {
              chat: { policy: "verbatim" },
              messages: { baseUrl: "https://api.deepseek.com/anthropic", policy: "verbatim" },
            },
            null,
            2,
          )}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error !== undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {FACE_META.map((meta) => {
            const entry = faces[meta.key];
            const enabled = entry !== undefined;
            const policy = entry?.policy ?? meta.defaultPolicy;
            const hasCustomUrl = Boolean(entry?.baseUrl);
            const showUrl = Boolean(expandedUrl[meta.key] || hasCustomUrl);

            return (
              <div
                key={meta.key}
                className={`rounded-md border p-2.5 transition-colors ${
                  enabled ? "border-primary/40 bg-background" : "border-border/60 bg-muted/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs font-medium">{meta.title}</p>
                  <Switch
                    checked={enabled}
                    onCheckedChange={(checked) =>
                      toggleFace(meta.key, checked, meta.defaultPolicy)
                    }
                    aria-label={`Enable ${meta.title}`}
                  />
                </div>

                {enabled ? (
                  <div className="mt-2.5 space-y-2 border-t border-border/60 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">Mode</span>
                      <div className="inline-flex rounded border border-border bg-muted/30 p-0.5">
                        <button
                          type="button"
                          onClick={() => setPolicy(meta.key, "verbatim")}
                          className={`rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            policy === "verbatim"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Passthrough
                        </button>
                        <button
                          type="button"
                          onClick={() => setPolicy(meta.key, "convert")}
                          className={`rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            policy === "convert"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Convert
                        </button>
                      </div>
                    </div>

                    {policy === "verbatim" ? (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedUrl((prev) => ({ ...prev, [meta.key]: !showUrl }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          {showUrl ? (
                            <ChevronDown className="size-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="size-3" aria-hidden="true" />
                          )}
                          <span>Custom endpoint URL (optional)</span>
                        </button>
                        {showUrl ? (
                          <Input
                            type="url"
                            className="mt-1 h-7 font-mono text-[11px]"
                            placeholder="Inherits main Base URL if empty"
                            value={entry?.baseUrl ?? ""}
                            onChange={(e) => setBaseUrl(meta.key, e.target.value)}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
