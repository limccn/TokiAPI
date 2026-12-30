// preset 档案整表 schema 校验（09-28 批次 5 + 12-29 Wave 3 cc-switch 分组厂商预设）。
import { describe, expect, it } from "vitest";
import { PROVIDER_PRESETS, providerPresetArchiveSchema } from "../src/providers/presets";
import { parseResolvedEndpoints } from "../src/providers/endpoints";
import { expandPresetTemplate, presetToFormFill } from "../app/modules/providers/form";
import { inferVendorKey } from "../app/modules/providers/vendor-key";
import { providerProtocolsSchema } from "../src/routes/providers/types";

const LEGACY_PRESET_IDS = [
  "b.ai",
  "deepseek",
  "kimi",
  "minimax",
  "moonshot",
  "openrouter",
  "z.ai",
];

describe("preset 整表 schema 校验（design §2.4 + Wave 3 分组预设）", () => {
  it("每条档案都过档案 schema（面键白名单 / 枚举值 / URL / reviewedAt 格式）", () => {
    for (const preset of PROVIDER_PRESETS) {
      const parsed = providerPresetArchiveSchema.safeParse(preset);
      expect(parsed.success, `preset '${preset.id}' failed schema validation`).toBe(true);
    }
  });

  it("保留全部 7 条既有 legacy id，id 两两唯一，且覆盖全部首批分组厂商", () => {
    const ids = PROVIDER_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const legacyId of LEGACY_PRESET_IDS) {
      expect(ids, `missing legacy preset '${legacyId}'`).toContain(legacyId);
    }
    expect(ids).toContain("openai-api");
    expect(ids).toContain("anthropic-api");
    expect(ids).toContain("gemini-api");
    expect(ids).toContain("xai-api");
    expect(ids).toContain("xai-subscription");
    expect(ids).toContain("github-copilot");
    expect(ids).toContain("zcode-cn");
    expect(ids).toContain("kimi-cn");
    expect(ids).toContain("minimax-cn");
    expect(ids).toContain("cf-ai-gateway");
  });

  it("每条档案都有 source/reviewedAt 且不晚于今天；custom 类型至少声明一个面", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (preset.providerType === "custom") {
        expect(Object.keys(preset.faces).length, `custom preset '${preset.id}' has no faces`).toBeGreaterThan(0);
      }
      expect(preset.source, `preset '${preset.id}' missing source`).toMatch(/\.md/);
      const parsedAt = Date.parse(preset.reviewedAt);
      expect(Number.isNaN(parsedAt), `preset '${preset.id}' reviewedAt is not a date`).toBe(false);
      expect(parsedAt, `preset '${preset.id}' reviewedAt is in the future`).toBeLessThanOrEqual(Date.now());
    }
  });

  it("档案两两不等（剔除身份字段后比内容）——复制粘贴改名档在这里红", () => {
    const at = (i: number) => {
      const p = PROVIDER_PRESETS[i];
      if (p === undefined) {
        throw new Error(`preset at index ${i} missing`);
      }
      return p;
    };
    for (let i = 0; i < PROVIDER_PRESETS.length; i++) {
      for (let j = i + 1; j < PROVIDER_PRESETS.length; j++) {
        const a = at(i);
        const b = at(j);
        const content = (p: typeof a) =>
          JSON.stringify({
            baseUrl: p.baseUrl,
            urlTemplate: p.urlTemplate,
            providerType: p.providerType,
            authMode: p.authMode,
            faces: p.faces,
            timeout: p.suggestedTimeoutMs,
          });
        expect(content(a), `presets '${a.id}' and '${b.id}' are content-identical`).not.toBe(
          content(b),
        );
      }
    }
  });

  it("baseUrl 形态：一律带完整路径（09-17 事故的形态约定），文档化的根 base 显式豁免", () => {
    // baseurl-shape-finding.md §2.2：openai 面字面拼接不补 /v1 —— bare origin 的 baseUrl
    // 就是那次 stg 事故（/api 全挂）的根因形态。豁免名单只收**官方文档明文**的根 base
    //（deepseek responses：base_url 与 chat 同根、端点 /responses 由解析层拼接）；
    // 新档案想进豁免名单必须先补官方证据。
    const ROOT_BASE_ALLOWLIST = new Set(["deepseek.responses"]);
    for (const preset of PROVIDER_PRESETS) {
      const entries: Array<[string, string]> = [["", preset.baseUrl]];
      for (const [face, declared] of Object.entries(preset.faces)) {
        if (declared?.baseUrl !== undefined) {
          entries.push([face, declared.baseUrl]);
        }
      }
      for (const [face, url] of entries) {
        const pathname = new URL(url).pathname;
        const isExempt = ROOT_BASE_ALLOWLIST.has(face === "" ? preset.id : `${preset.id}.${face}`);
        if (!isExempt) {
          expect(
            pathname.length > 1,
            `preset '${preset.id}'${face ? ` face '${face}'` : ""} baseUrl '${url}' is a bare origin`,
          ).toBe(true);
        }
      }
    }
  });

  it("全链路 teeth：全部档案（含 ready/beta/planned）预填产物都能被解析真源消费并逐面保真", () => {
    for (const preset of PROVIDER_PRESETS) {
      const patch = presetToFormFill(preset);
      const targetType = patch.type ?? "custom";
      const protocolsText = patch.protocolsText ?? "";
      let protocolsJson: string | null = null;
      let declaredFaceKeys: string[] | null = null;
      if (targetType === "custom") {
        expect(protocolsText.length > 0, `preset '${preset.id}' prefill has no protocols`).toBe(true);
        const protocols = providerProtocolsSchema.safeParse(JSON.parse(protocolsText));
        expect(protocols.success, `preset '${preset.id}' prefill failed face contract`).toBe(true);
        if (!protocols.success) continue;
        protocolsJson = JSON.stringify(protocols.data);
        declaredFaceKeys = Object.keys(protocols.data).sort();
      } else {
        expect(protocolsText, `non-custom preset '${preset.id}' should not emit protocolsText`).toBe("");
      }

      const resolved = parseResolvedEndpoints({
        type: targetType,
        baseUrl: patch.baseUrl ?? "",
        protocols: protocolsJson,
      });
      expect(resolved.length, `preset '${preset.id}' resolved no endpoints`).toBeGreaterThan(0);

      if (targetType === "custom" && declaredFaceKeys !== null) {
        expect(
          [...resolved.map((e) => e.face)].sort(),
          `preset '${preset.id}' resolved faces drifted from declared protocols`,
        ).toEqual(declaredFaceKeys);
        for (const endpoint of resolved) {
          // verbatim 面 = 字节直通（streamPassthrough 是独立属性，不是 policy 的影子）
          expect(
            endpoint.streamPassthrough,
            `preset '${preset.id}' face '${endpoint.face}' streamPassthrough mismatch`,
          ).toBe(endpoint.policy === "verbatim");
        }
      } else if (targetType === "anthropic") {
        expect([...resolved.map((e) => e.face)].sort()).toEqual(["chat", "messages"]);
        const messagesEp = resolved.find((e) => e.face === "messages");
        expect(messagesEp?.policy).toBe("convert");
        expect(messagesEp?.streamPassthrough).toBe(true);
      } else if (targetType === "gemini") {
        for (const endpoint of resolved) {
          expect(endpoint.dialect).toBe("gemini");
        }
      }
    }
  });

  it("CF AI Gateway 动态模板展开正确生成 URL、类型与认证 Header", () => {
    const cfPreset = PROVIDER_PRESETS.find((p) => p.id === "cf-ai-gateway");
    expect(cfPreset).toBeDefined();
    if (!cfPreset) return;

    const patch = expandPresetTemplate(cfPreset, {
      accountId: "acc123",
      gatewayId: "gw-main",
      targetProvider: "google-ai-studio",
      cfAigToken: "tok_secret",
    });
    expect(patch.baseUrl).toBe(
      "https://gateway.ai.cloudflare.com/v1/acc123/gw-main/google-ai-studio",
    );
    expect(patch.type).toBe("gemini");
    expect(patch.protocolsText).toBe("");
    expect(patch.httpOptionsText).toContain("cf-aig-authorization");
    expect(patch.httpOptionsText).toContain("Bearer tok_secret");
  });

  it("Phase 2 Copilot 预设已就绪，主流厂商推荐模型已同步 OpenRouter 最新版本", () => {
    const copilot = PROVIDER_PRESETS.find((p) => p.id === "github-copilot");
    expect(copilot?.status).toBe("ready");
    expect(copilot?.authMode).toBe("copilot_oauth");

    const openrouter = PROVIDER_PRESETS.find((p) => p.id === "openrouter");
    expect(openrouter?.suggestedModels).toContain("openai/gpt-6.3-astra");
    expect(openrouter?.suggestedModels).toContain("anthropic/claude-sonnet-5.6");
    expect(openrouter?.suggestedModels).toContain("google/gemini-4-neon");

    const gemini = PROVIDER_PRESETS.find((p) => p.id === "gemini-api");
    expect(gemini?.suggestedModels).toContain("gemini-4-neon");
    expect(gemini?.suggestedModels).toContain("gemini-embedding-2");
  });

  it("inferVendorKey 覆盖主流厂商、URL 推断与兜底 other", () => {
    expect(inferVendorKey({ preset: "gemini-api" })).toBe("google");
    expect(inferVendorKey({ baseUrl: "https://openrouter.ai/api/v1" })).toBe("openrouter");
    expect(inferVendorKey({ baseUrl: "https://api.b.ai/v1" })).toBe("b.ai");
    expect(inferVendorKey({ baseUrl: "https://api.typesafe.ai/v1" })).toBe("typesafe");
    expect(inferVendorKey({ baseUrl: "https://gateway.ai.cloudflare.com/v1/a/b/openai" })).toBe(
      "cf-ai-gateway",
    );
    expect(inferVendorKey({ type: "custom", baseUrl: "https://my-local-llm.internal/v1" })).toBe(
      "other",
    );
  });
});
