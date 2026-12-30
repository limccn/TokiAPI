import { describe, expect, it } from "vitest";
import { resolveModelId } from "../src/lib/model-id";

describe("resolveModelId wildcard routing (Wave 5)", () => {
  it("matches catch-all * passthrough", () => {
    const res = resolveModelId({ "*": "*" }, "openai/gpt-6.3-astra");
    expect(res).toEqual({
      matched: true,
      upstream: "openai/gpt-6.3-astra",
      billing: "openai/gpt-6.3-astra",
    });
  });

  it("matches prefix wildcard with passthrough and prefix rewrite", () => {
    const passthrough = resolveModelId({ "claude-*": "*" }, "claude-sonnet-5.6");
    expect(passthrough).toEqual({
      matched: true,
      upstream: "claude-sonnet-5.6",
      billing: "claude-sonnet-5.6",
    });

    const rewrite = resolveModelId({ "claude-*": "anthropic/claude-*" }, "claude-sonnet-5.6");
    expect(rewrite).toEqual({
      matched: true,
      upstream: "anthropic/claude-sonnet-5.6",
      billing: "claude-sonnet-5.6",
    });
  });

  it("prefers exact match and longest wildcard prefix", () => {
    const models = {
      "*": "fallback-model",
      "claude-*": "anthropic/claude-*",
      "claude-sonnet-*": "anthropic/sonnet-*",
      "claude-sonnet-5.6": "exact-sonnet-5.6",
    };

    expect(resolveModelId(models, "claude-sonnet-5.6").upstream).toBe("exact-sonnet-5.6");
    expect(resolveModelId(models, "claude-sonnet-5.5").upstream).toBe("anthropic/sonnet-5.5");
    expect(resolveModelId(models, "claude-opus-5.6").upstream).toBe("anthropic/claude-opus-5.6");
    expect(resolveModelId(models, "gpt-6.3-astra").upstream).toBe("fallback-model");
  });

  it("strips [1m] suffix before wildcard matching and billing", () => {
    const res = resolveModelId({ "claude-*": "anthropic/claude-*" }, "claude-opus-5.6[1m]");
    expect(res).toEqual({
      matched: true,
      upstream: "anthropic/claude-opus-5.6",
      billing: "claude-opus-5.6",
    });
  });
});
