// 结构化 HTTP Options 与出站 GeoIP / 身份头伪装编辑器（Wave 2）。
// 同步读写 httpOptionsText JSON，兼容「留空 = 保持原密文」与掩码哨兵语义。
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const GEO_PRESETS: Record<string, { country: string; ip: string; acceptLanguage: string }> = {
  US: { country: "US", ip: "104.28.14.21", acceptLanguage: "en-US,en;q=0.9" },
  JP: { country: "JP", ip: "133.242.18.42", acceptLanguage: "ja-JP,ja;q=0.9,en-US;q=0.8" },
  SG: { country: "SG", ip: "128.199.84.12", acceptLanguage: "en-SG,en;q=0.9" },
  GB: { country: "GB", ip: "185.199.108.15", acceptLanguage: "en-GB,en;q=0.9" },
};

interface ParsedHttpOptions {
  userAgent?: string;
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  geoPolicy?: {
    mode: "strip" | "passthrough" | "spoof";
    country?: string;
    ip?: string;
    acceptLanguage?: string;
    overrideCfHeaders?: boolean;
  };
}

function safeParseOptions(text: string): ParsedHttpOptions {
  const trimmed = text.trim();
  if (!trimmed) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as ParsedHttpOptions;
    }
  } catch {
    // 保持原始文本让 JSON 模式展示错误
  }
  return {};
}

function serializeOptions(opts: ParsedHttpOptions): string {
  const out: ParsedHttpOptions = {};
  if (opts.userAgent && opts.userAgent.trim().length > 0) {
    out.userAgent = opts.userAgent.trim();
  }
  if (opts.headers && Object.keys(opts.headers).length > 0) {
    out.headers = opts.headers;
  }
  if (opts.body && Object.keys(opts.body).length > 0) {
    out.body = opts.body;
  }
  if (opts.geoPolicy) {
    out.geoPolicy = opts.geoPolicy;
  }
  return Object.keys(out).length === 0 ? "" : JSON.stringify(out, null, 2);
}

export interface HttpOptionsEditorProps {
  value: string;
  onChange: (nextText: string) => void;
  error: string | null;
}

export function HttpOptionsEditor({ value, onChange, error }: HttpOptionsEditorProps) {
  const [rawMode, setRawMode] = useState(false);
  const parsed = safeParseOptions(value);
  const geo = parsed.geoPolicy ?? { mode: "strip" as const };

  const patchOptions = (patch: Partial<ParsedHttpOptions>) => {
    onChange(serializeOptions({ ...parsed, ...patch }));
  };

  const patchGeo = (
    nextGeo: Partial<NonNullable<ParsedHttpOptions["geoPolicy"]>>,
  ) => {
    const merged = { ...geo, ...nextGeo };
    if (merged.mode === "strip" && !merged.country && !merged.ip && !merged.acceptLanguage) {
      const rest = { ...parsed };
      delete rest.geoPolicy;
      onChange(serializeOptions(rest));
      return;
    }
    patchOptions({ geoPolicy: merged });
  };

  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-sm font-medium">HTTP options &amp; outbound GeoIP policy</Label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 px-2 text-xs"
          onClick={() => setRawMode((v) => !v)}
        >
          {rawMode ? "Structured view" : "Raw JSON"}
        </Button>
      </div>

      {rawMode ? (
        <Textarea
          id="provider-http-options"
          rows={5}
          className="font-mono text-xs"
          placeholder={JSON.stringify(
            {
              userAgent: "MyAgent/1.0",
              headers: { "X-Provider": "acme" },
              geoPolicy: { mode: "spoof", country: "US", ip: "104.28.14.21" },
            },
            null,
            2,
          )}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error !== null}
        />
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="provider-geo-mode" className="text-xs">
              Outbound GeoIP / Client IP headers
            </Label>
            <Select
              id="provider-geo-mode"
              value={geo.mode}
              onChange={(e) =>
                patchGeo({ mode: e.target.value as "strip" | "passthrough" | "spoof" })
              }
            >
              <option value="strip">strip — do not forward client IP/GeoIP headers (default)</option>
              <option value="passthrough">passthrough — forward client IP/language headers</option>
              <option value="spoof">spoof — send custom region/IP identity headers</option>
            </Select>
            {geo.mode === "spoof" ? (
              <div className="space-y-2 rounded border border-border/70 bg-muted/20 p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Region preset:</span>
                  {Object.keys(GEO_PRESETS).map((code) => (
                    <Button
                      key={code}
                      type="button"
                      size="sm"
                      variant={geo.country === code ? "default" : "outline"}
                      className="h-6 px-2 text-[11px]"
                      onClick={() => patchGeo({ mode: "spoof", ...GEO_PRESETS[code] })}
                    >
                      {code}
                    </Button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="geo-country" className="text-[11px]">
                      Country (ISO-2)
                    </Label>
                    <Input
                      id="geo-country"
                      className="h-7 font-mono text-xs"
                      placeholder="US"
                      maxLength={2}
                      value={geo.country ?? ""}
                      onChange={(e) => patchGeo({ country: e.target.value.toUpperCase() || undefined })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="geo-ip" className="text-[11px]">
                      Spoofed IP (X-Forwarded-For)
                    </Label>
                    <Input
                      id="geo-ip"
                      className="h-7 font-mono text-xs"
                      placeholder="104.28.14.21"
                      value={geo.ip ?? ""}
                      onChange={(e) => patchGeo({ ip: e.target.value || undefined })}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="geo-lang" className="text-[11px]">
                    Accept-Language
                  </Label>
                  <Input
                    id="geo-lang"
                    className="h-7 font-mono text-xs"
                    placeholder="en-US,en;q=0.9"
                    value={geo.acceptLanguage ?? ""}
                    onChange={(e) => patchGeo({ acceptLanguage: e.target.value || undefined })}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={geo.overrideCfHeaders === true}
                    onChange={(e) => patchGeo({ overrideCfHeaders: e.target.checked })}
                  />
                  <span>Also send CF-IPCountry header (effective for non-Cloudflare upstreams)</span>
                </label>
              </div>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              Note: Cloudflare Workers edge runtime controls TCP egress IP and overwrites{" "}
              <code>CF-Connecting-IP</code> / <code>CF-IPCountry</code> on Cloudflare-proxied
              upstreams; application-level spoofing applies to standard proxy headers.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="provider-ua" className="text-xs">
              User-Agent override (optional)
            </Label>
            <Input
              id="provider-ua"
              className="h-8 font-mono text-xs"
              placeholder="e.g. ClaudeCode/1.0"
              value={parsed.userAgent ?? ""}
              onChange={(e) => patchOptions({ userAgent: e.target.value || undefined })}
            />
          </div>
        </div>
      )}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        Stored custom header values are masked — switch to Raw JSON only when replacing headers or
        body overrides; leave empty to keep existing encrypted values.
      </p>
    </div>
  );
}
