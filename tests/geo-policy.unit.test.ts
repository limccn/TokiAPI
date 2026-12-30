import { describe, expect, it } from "vitest";
import { buildUpstreamHeaders } from "../src/providers/http-options";
import type { ProviderConfig } from "../src/providers/types";
import {
  emptyProviderForm,
  modelsMapTextSchema,
  parseBasicsUpdate,
} from "../app/modules/providers/form";

const baseCfg: ProviderConfig = {
  type: "openai",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "sk-test",
  models: { "gpt-4o": "gpt-4o" },
};

describe("Wave 2: outbound geoPolicy & structured form helpers", () => {
  it("strip mode (default) removes any geo/IP headers", () => {
    const headers = buildUpstreamHeaders(
      {
        "Content-Type": "application/json",
        "X-Forwarded-For": "1.2.3.4",
        "CF-IPCountry": "CN",
      },
      baseCfg,
      { ip: "9.9.9.9", country: "US", acceptLanguage: "en-US" },
    );
    expect(headers["X-Forwarded-For"]).toBeUndefined();
    expect(headers["CF-IPCountry"]).toBeUndefined();
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("passthrough mode forwards incoming IP and Accept-Language", () => {
    const headers = buildUpstreamHeaders(
      { "Content-Type": "application/json" },
      { ...baseCfg, httpOptions: { geoPolicy: { mode: "passthrough", overrideCfHeaders: true } } },
      { ip: "203.0.113.5", country: "JP", acceptLanguage: "ja-JP" },
    );
    expect(headers["X-Forwarded-For"]).toBe("203.0.113.5");
    expect(headers["X-Real-IP"]).toBe("203.0.113.5");
    expect(headers["CF-IPCountry"]).toBe("JP");
    expect(headers["Accept-Language"]).toBe("ja-JP");
  });

  it("spoof mode injects configured region/IP headers and lets explicit headers win", () => {
    const headers = buildUpstreamHeaders(
      { "Content-Type": "application/json" },
      {
        ...baseCfg,
        httpOptions: {
          userAgent: "CustomAgent/2.0",
          headers: { "X-Custom": "1" },
          geoPolicy: {
            mode: "spoof",
            country: "US",
            ip: "104.28.14.21",
            acceptLanguage: "en-US,en;q=0.9",
            overrideCfHeaders: true,
          },
        },
      },
      { ip: "198.51.100.1", country: "CN" },
    );
    expect(headers["X-Forwarded-For"]).toBe("104.28.14.21");
    expect(headers["X-Real-IP"]).toBe("104.28.14.21");
    expect(headers["CF-IPCountry"]).toBe("US");
    expect(headers["Accept-Language"]).toBe("en-US,en;q=0.9");
    expect(headers["User-Agent"]).toBe("CustomAgent/2.0");
    expect(headers["X-Custom"]).toBe("1");
  });

  it("modelsMapTextSchema supports same-name shorthand and # comments", () => {
    const parsed = modelsMapTextSchema.safeParse(
      "# comment line\ngpt-4o\nclaude-sonnet=claude-sonnet-4-5\n\n  gemini-2.5-pro  ",
    );
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual({
      "gpt-4o": "gpt-4o",
      "claude-sonnet": "claude-sonnet-4-5",
      "gemini-2.5-pro": "gemini-2.5-pro",
    });
  });

  it("parseBasicsUpdate emits protocols: null when clearProtocols is true", () => {
    const form = {
      ...emptyProviderForm(),
      name: "test-provider",
      type: "openai" as const,
      baseUrl: "https://api.openai.com/v1",
      protocolsText: '{"chat":{"policy":"verbatim"}}',
      clearProtocols: true,
    };
    const parsed = parseBasicsUpdate(form);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.protocols).toBeNull();
  });
});
