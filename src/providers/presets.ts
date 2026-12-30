// preset 档案常量表（09-28 批次 5 + 12-29 Wave 3 cc-switch 风格分组厂商预设）。
//
// **代码 const，不是 DB 表、不做管理台 CRUD、不走 render 生成**：
// 厂商 URL 形态 / 认证风格是人工核定的事实，fail-fast 等价物 = 整表 schema 校验单测
// （tests/provider-presets.unit.test.ts）。
//
// **运行时零分支（AC2）**：本表只被管理台常量端点（GET /api/providers/presets）与建档
// 预填消费；proxy.ts / 适配器层不得出现任何厂商名分支。
import { z } from "zod";
import type { ProviderFace } from "./endpoints";

// ============= 档案形态（schema 即契约）=============

export const presetCategorySchema = z.enum([
  "global",
  "aggregator",
  "china",
  "fallback",
  "custom",
]);
export const presetRegionSchema = z.enum(["global", "cn"]);
export const presetAuthModeSchema = z.enum([
  "api_key",
  "subscription_key",
  "copilot_oauth",
  "oauth_passthrough",
  "gateway",
]);
export const presetProviderTypeSchema = z.enum([
  "openai",
  "anthropic",
  "gemini",
  "custom",
]);
export const presetStatusSchema = z.enum(["ready", "beta", "planned"]);

export const presetTemplateFieldSchema = z
  .object({
    key: z.string().min(1).max(60),
    label: z.string().min(1).max(100),
    placeholder: z.string().max(200).optional(),
    required: z.boolean(),
    kind: z.enum(["text", "secret", "select"]),
    defaultValue: z.string().max(200).optional(),
    options: z
      .array(
        z.object({
          value: z.string().min(1),
          label: z.string().min(1),
        }),
      )
      .optional(),
  })
  .strict();

/** 单面档案。policy 必填（预填进 protocols JSON 的显式值，不依赖解析层默认的隐式知识）。 */
const presetFaceSchema = z
  .object({
    baseUrl: z.string().url().max(500).optional(),
    policy: z.enum(["verbatim", "convert"]),
    authStyle: z.enum(["bearer", "x-api-key", "x-goog-api-key"]).optional(),
  })
  .strict();

// 面键闭集（与解析真源 ProviderFace 编译期锁死）
const presetFaceEntries = {
  chat: presetFaceSchema.optional(),
  completions: presetFaceSchema.optional(),
  embeddings: presetFaceSchema.optional(),
  messages: presetFaceSchema.optional(),
  responses: presetFaceSchema.optional(),
  systemone: presetFaceSchema.optional(),
} satisfies Record<ProviderFace, unknown>;

const presetFacesSchema = z.object(presetFaceEntries).strict();

export const providerPresetArchiveSchema = z
  .object({
    /** preset 标签值：写进 providers.preset 列（数据非代码，D1）。 */
    id: z.string().min(1).max(100),
    /** 厂商归属 ID（同厂商多接入方式/多区域聚合在同一厂商卡片下）。 */
    vendor: z.string().min(1).max(60),
    /** 厂商展示名。 */
    vendorLabel: z.string().min(1).max(100),
    /** UI 变体展示名。 */
    label: z.string().min(1).max(100),
    /** 分组类别（cc-switch 风格分组）。 */
    category: presetCategorySchema,
    /** 接入区域（中国厂商区分国内站 cn 与国际站 global）。 */
    region: presetRegionSchema,
    /** 接入认证方式。 */
    authMode: presetAuthModeSchema,
    /** 建档默认 provider.type（gemini / anthropic / openai / custom）。 */
    providerType: presetProviderTypeSchema,
    /** 建档主端点（baseUrl 输入框的预填值；含动态模板时为示例/占位 URL）。 */
    baseUrl: z.string().url().max(500),
    /** 动态 URL 模板（如 CF AI Gateway）。 */
    urlTemplate: z.string().min(1).max(500).optional(),
    /** 动态模板字段定义（建档期由前端纯函数展开为标准 baseUrl + httpOptions）。 */
    templateFields: z.array(presetTemplateFieldSchema).optional(),
    /** 协议矩阵（providerType === "custom" 时必填非空；providerType === "gemini" 时留空）。 */
    faces: presetFacesSchema,
    /** 推荐常用模型列表（建档一键勾选填充 models 映射）。 */
    suggestedModels: z.array(z.string().min(1)).optional(),
    /** 建议超时起点（ms）。 */
    suggestedTimeoutMs: z.number().int().min(1000).max(600_000),
    /** 状态：ready（立即可用）| beta（实验）| planned（Phase 2 待上线，前端置灰）。 */
    status: presetStatusSchema,
    /** 非官方订阅或特殊接入的风险提示。 */
    riskNotice: z.string().min(1).optional(),
    /** 证据来源（仓内研究/任务文档路径）。 */
    source: z.string().min(1),
    /** 人工核定日期（ISO date，YYYY-MM-DD）。 */
    reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** 实测缺口 / 注意事项（管理台展示）。 */
    notes: z.string().min(1).optional(),
  })
  .strict();

export type ProviderPresetArchive = z.infer<typeof providerPresetArchiveSchema>;
export type ProviderPresetFace = z.infer<typeof presetFaceSchema>;
export type PresetCategory = z.infer<typeof presetCategorySchema>;
export type PresetRegion = z.infer<typeof presetRegionSchema>;
export type PresetAuthMode = z.infer<typeof presetAuthModeSchema>;
export type PresetTemplateField = z.infer<typeof presetTemplateFieldSchema>;

// ============= 档案本体 =============
// 值的纪律：只写有出处的值；保留批次 5 全部 7 条既有 id（deepseek / moonshot / openrouter /
// b.ai / kimi / z.ai / minimax）向后兼容；Phase 2 未实现 OAuth 流以 status: "planned" 标注。
export const PROVIDER_PRESETS: readonly ProviderPresetArchive[] = [
  // ---------- Global First-Party ----------
  {
    id: "openai-api",
    vendor: "openai",
    vendorLabel: "OpenAI",
    label: "OpenAI (API Key)",
    category: "global",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.openai.com/v1",
    faces: {
      chat: { policy: "verbatim" },
      responses: { policy: "convert" },
      embeddings: { policy: "convert" },
    },
    suggestedModels: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.2-astra-pro", "gpt-6.2-cyber"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (OpenAI API Key)",
    reviewedAt: "2026-12-29",
    notes:
      "Official OpenAI Platform endpoint. Responses face defaults to convert so Codex Lite adaptation remains active; flip to verbatim if direct Responses passthrough is desired.",
  },
  {
    id: "openai-chatgpt-oauth",
    vendor: "openai",
    vendorLabel: "OpenAI",
    label: "OpenAI (ChatGPT Subscription OAuth)",
    category: "global",
    region: "global",
    authMode: "oauth_passthrough",
    providerType: "custom",
    baseUrl: "https://chatgpt.com/backend-api/codex",
    faces: {
      responses: { policy: "verbatim" },
    },
    suggestedTimeoutMs: 90_000,
    status: "planned",
    riskNotice:
      "Unofficial subscription OAuth passthrough violates OpenAI Terms of Service and carries account suspension risk. Scheduled for Phase 2 with D1 optimistic-lock token refresh.",
    source: ".trellis/tasks/08-27-subscription-upstream/research/openai-subscription-api-key.md",
    reviewedAt: "2026-12-29",
  },
  {
    id: "anthropic-api",
    vendor: "anthropic",
    vendorLabel: "Anthropic (Claude)",
    label: "Anthropic Claude (API Key)",
    category: "global",
    region: "global",
    authMode: "api_key",
    providerType: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    faces: {
      messages: { policy: "convert", authStyle: "x-api-key" },
    },
    suggestedModels: ["claude-sonnet-5.6", "claude-opus-5.6", "claude-haiku-5.5"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (Anthropic API Key)",
    reviewedAt: "2026-12-29",
    notes:
      "Official Anthropic API using x-api-key + anthropic-version: 2023-06-01. Supports native Messages verbatim streaming and Chat Completions conversion.",
  },
  {
    id: "anthropic-subscription",
    vendor: "anthropic",
    vendorLabel: "Anthropic (Claude)",
    label: "Anthropic Claude (Subscription OAuth)",
    category: "global",
    region: "global",
    authMode: "oauth_passthrough",
    providerType: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    faces: {
      messages: { policy: "convert", authStyle: "bearer" },
    },
    suggestedTimeoutMs: 90_000,
    status: "planned",
    riskNotice:
      "Unofficial Claude Pro/Max/Enterprise OAuth token passthrough is prohibited by Anthropic ToS and may result in account ban. Scheduled for Phase 2.",
    source: ".trellis/tasks/08-27-subscription-upstream/research/claude-subscription-api-key.md",
    reviewedAt: "2026-12-29",
  },
  {
    id: "gemini-api",
    vendor: "google",
    vendorLabel: "Google Gemini",
    label: "Google Gemini (API Key)",
    category: "global",
    region: "global",
    authMode: "api_key",
    providerType: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    faces: {},
    suggestedModels: ["gemini-4-neon", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-embedding-2"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-upstream-gemini-protocol-adaptation/prd.md §R1",
    reviewedAt: "2026-12-29",
    notes:
      "Official Google Gemini Developer API using x-goog-api-key header. Supports OpenAI Chat/Messages/Embeddings conversion, function calling, thinking budgets, and cached token billing.",
  },
  {
    id: "google-one-subscription",
    vendor: "google",
    vendorLabel: "Google Gemini",
    label: "Google Gemini (Google One Subscription)",
    category: "global",
    region: "global",
    authMode: "oauth_passthrough",
    providerType: "gemini",
    baseUrl: "https://cloudcode-pa.googleapis.com/v1internal",
    faces: {},
    suggestedTimeoutMs: 90_000,
    status: "planned",
    riskNotice:
      "Unofficial Google One / OAuth subscription passthrough carries account restriction risk. Scheduled for Phase 2 after dedicated protocol verification.",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (Google One)",
    reviewedAt: "2026-12-29",
  },
  {
    id: "xai-api",
    vendor: "xai",
    vendorLabel: "xAI (Grok)",
    label: "xAI (API Key)",
    category: "global",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.x.ai/v1",
    faces: {
      chat: { policy: "verbatim" },
      responses: { policy: "convert" },
    },
    suggestedModels: ["grok-4.7", "grok-4.6", "grok-4.5"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (xAI API Key)",
    reviewedAt: "2026-12-29",
    notes: "Official xAI OpenAI-compatible endpoint with Bearer authentication.",
  },
  {
    id: "xai-subscription",
    vendor: "xai",
    vendorLabel: "xAI (Grok)",
    label: "xAI (Subscription)",
    category: "global",
    region: "global",
    authMode: "oauth_passthrough",
    providerType: "custom",
    baseUrl: "https://grok.com/rest/app-chat",
    faces: {
      chat: { policy: "convert" },
    },
    suggestedTimeoutMs: 90_000,
    status: "planned",
    riskNotice:
      "Unofficial xAI / SuperGrok subscription passthrough carries account suspension risk. Scheduled for Phase 2.",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (xAI Subscription)",
    reviewedAt: "2026-12-29",
  },
  {
    id: "github-copilot",
    vendor: "github-copilot",
    vendorLabel: "GitHub Copilot",
    label: "GitHub Copilot (Subscription)",
    category: "global",
    region: "global",
    authMode: "copilot_oauth",
    providerType: "custom",
    baseUrl: "https://api.githubcopilot.com/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: { policy: "verbatim", authStyle: "bearer" },
      responses: { policy: "convert" },
    },
    suggestedModels: ["gpt-6.3-astra", "claude-sonnet-5.6", "gemini-4-neon"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/08-27-subscription-upstream/research/github-copilot-api-token.md",
    reviewedAt: "2026-12-30",
    notes:
      "Official GitHub Copilot model API. Exchanges GitHub OAuth/PAT token for short-lived Copilot token via api.github.com/copilot_internal/v2/token (cached in CACHE_KV).",
  },

  // ---------- Decision Models (System One / Jev) ----------
  {
    id: "typesafe-jev",
    vendor: "typesafe",
    vendorLabel: "TypeSafe AI (Jev)",
    label: "TypeSafe AI Jev (System One API Key)",
    category: "global",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.typesafe.ai/v1",
    faces: {
      systemone: { policy: "verbatim" },
    },
    suggestedModels: ["jev-latest"],
    suggestedTimeoutMs: 30_000,
    status: "beta",
    source: ".trellis/tasks/12-29-reasoning-model-jev-adaptation/prd.md §R2",
    reviewedAt: "2026-12-29",
    notes:
      "TypeSafe AI System One (Jev) non-autoregressive decision model endpoint (/v1/systemone). Input-only billing (configure output_price = 0 in models table).",
  },

  // ---------- Aggregators ----------
  {
    id: "openrouter",
    vendor: "openrouter",
    vendorLabel: "OpenRouter",
    label: "OpenRouter (API Key)",
    category: "aggregator",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://openrouter.ai/api/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: { policy: "verbatim" },
      responses: { policy: "convert" },
    },
    suggestedModels: ["openai/gpt-6.3-astra", "anthropic/claude-sonnet-5.6", "google/gemini-4-neon", "deepseek/deepseek-v4.1-flash-1214"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source:
      "baseUrl：.trellis/tasks/09-07-upstream-adapter-optimization/research/baseurl-shape-finding.md §2.2；协议矩阵：industry-survey-2.md §2#3 + §3",
    reviewedAt: "2026-09-17",
    notes:
      "Aggregator (same base, request-shape routing). Messages-face auth is pending probe P1' (whether an explicit Authorization header override is needed); chat face unaffected either way.",
  },
  {
    id: "b.ai",
    vendor: "b.ai",
    vendorLabel: "b.ai",
    label: "b.ai (Aggregator API Key)",
    category: "aggregator",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.b.ai/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: { policy: "verbatim" },
    },
    suggestedTimeoutMs: 120_000,
    status: "ready",
    source:
      "baseUrl：.trellis/tasks/09-07-upstream-adapter-optimization/research/baseurl-shape-finding.md §2.2；超时 120s：.trellis/spec/backend/proxy-protocols.md §19",
    reviewedAt: "2026-09-17",
    notes:
      "Masked-codename aggregator — no public docs (Responses face unverifiable, omitted). Slow long-generation models exhaust the 60s default; 120s is the measured starting point.",
  },

  // ---------- China Vendors (CN / Global Dual-Region + Coding Plan) ----------
  {
    id: "deepseek",
    vendor: "deepseek",
    vendorLabel: "DeepSeek",
    label: "DeepSeek (API Key)",
    category: "china",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.deepseek.com/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: {
        baseUrl: "https://api.deepseek.com/anthropic",
        policy: "verbatim",
        authStyle: "x-api-key",
      },
      responses: { baseUrl: "https://api.deepseek.com", policy: "convert" },
    },
    suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source:
      ".trellis/tasks/09-07-upstream-adapter-optimization/research/industry-survey-2.md §3 矩阵行 DeepSeek；baseUrl 形态另见 baseurl-shape-finding.md §2.2",
    reviewedAt: "2026-09-15",
    notes:
      "Single unified global/CN endpoint (api.deepseek.com). Thinking models need reasoningRoundtrip=true — set per record.",
  },
  {
    id: "z.ai",
    vendor: "zcode",
    vendorLabel: "zcode / Z.ai (GLM)",
    label: "Z.ai Global (API Key)",
    category: "china",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.z.ai/api/paas/v4",
    faces: {
      chat: { policy: "verbatim" },
      messages: {
        baseUrl: "https://api.z.ai/api/anthropic",
        policy: "verbatim",
        authStyle: "bearer",
      },
    },
    suggestedModels: ["glm-5.4", "glm-5.3-flash", "glm-5.3-prime"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source:
      ".trellis/tasks/09-07-upstream-adapter-optimization/research/industry-survey-2.md §1#1（docs.z.ai 官方实证，2026-09-15）",
    reviewedAt: "2026-09-15",
    notes:
      "International Z.ai endpoint. Claude Code guide documents Bearer auth for the anthropic face — add an Authorization header override via HTTP options if x-api-key is rejected.",
  },
  {
    id: "zcode-cn",
    vendor: "zcode",
    vendorLabel: "zcode / Z.ai (GLM)",
    label: "Zhipu Open Platform CN (API Key)",
    category: "china",
    region: "cn",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    faces: {
      chat: { policy: "verbatim" },
      messages: {
        baseUrl: "https://open.bigmodel.cn/api/anthropic",
        policy: "verbatim",
        authStyle: "bearer",
      },
    },
    suggestedModels: ["glm-5.4", "glm-5.3-flash", "glm-5.3-prime"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (zcode CN)",
    reviewedAt: "2026-12-29",
    notes: "China mainland Zhipu BigModel endpoint (CN account / RMB billing).",
  },
  {
    id: "zcode-coding-cn",
    vendor: "zcode",
    vendorLabel: "zcode / Z.ai (GLM)",
    label: "GLM Coding Plan CN (Subscription)",
    category: "china",
    region: "cn",
    authMode: "subscription_key",
    providerType: "custom",
    baseUrl: "https://open.bigmodel.cn/api/coding/paas/v4",
    faces: {
      chat: { policy: "verbatim" },
    },
    suggestedModels: ["glm-5.4", "glm-5.3-flash", "glm-5.3-prime"],
    suggestedTimeoutMs: 90_000,
    status: "beta",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (GLM Coding Plan CN)",
    reviewedAt: "2026-12-29",
    notes:
      "China GLM Coding Plan dedicated endpoint using subscription API Key (no OAuth exchange required).",
  },
  {
    id: "zcode-coding-global",
    vendor: "zcode",
    vendorLabel: "zcode / Z.ai (GLM)",
    label: "Z.ai Coding Plan Global (Subscription)",
    category: "china",
    region: "global",
    authMode: "subscription_key",
    providerType: "custom",
    baseUrl: "https://api.z.ai/api/coding/paas/v4",
    faces: {
      chat: { policy: "verbatim" },
    },
    suggestedModels: ["glm-5.4", "glm-5.3-flash", "glm-5.3-prime"],
    suggestedTimeoutMs: 90_000,
    status: "beta",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (Z.ai Coding Plan Global)",
    reviewedAt: "2026-12-29",
    notes:
      "International Z.ai Coding Plan dedicated endpoint using subscription API Key.",
  },
  {
    id: "moonshot",
    vendor: "kimi",
    vendorLabel: "Kimi (Moonshot)",
    label: "Moonshot Global (API Key)",
    category: "china",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.moonshot.ai/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: {
        baseUrl: "https://api.moonshot.ai/anthropic",
        policy: "verbatim",
        authStyle: "bearer",
      },
    },
    suggestedModels: ["kimi-k3.2-flash", "kimi-k3.1-pro", "kimi-k3"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source:
      ".trellis/tasks/09-07-upstream-adapter-optimization/research/industry-survey.md §1（platform.moonshot.ai）",
    reviewedAt: "2026-09-15",
    notes: "International Moonshot endpoint (USD billing).",
  },
  {
    id: "kimi",
    vendor: "kimi",
    vendorLabel: "Kimi (Moonshot)",
    label: "Kimi Platform Global (Chat Only)",
    category: "china",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.moonshot.ai/v1",
    faces: {
      chat: { policy: "verbatim" },
    },
    suggestedModels: ["kimi-k3.2-flash"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source:
      ".trellis/tasks/09-07-upstream-adapter-optimization/research/industry-survey-2.md §2#1 + §3（platform.kimi.ai）",
    reviewedAt: "2026-09-15",
    notes:
      "Legacy chat-only Kimi preset kept for backward compatibility. Prefer Moonshot Global or Kimi CN for Anthropic messages face.",
  },
  {
    id: "kimi-cn",
    vendor: "kimi",
    vendorLabel: "Kimi (Moonshot)",
    label: "Kimi / Moonshot CN (API Key)",
    category: "china",
    region: "cn",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.moonshot.cn/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: {
        baseUrl: "https://api.moonshot.cn/anthropic",
        policy: "verbatim",
        authStyle: "bearer",
      },
    },
    suggestedModels: ["kimi-k3.2-flash", "kimi-k3.1-pro", "kimi-k3"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (Kimi CN)",
    reviewedAt: "2026-12-29",
    notes: "China mainland Moonshot / Kimi endpoint (CN account / RMB billing).",
  },
  {
    id: "kimi-coding",
    vendor: "kimi",
    vendorLabel: "Kimi (Moonshot)",
    label: "Kimi For Coding (Subscription)",
    category: "china",
    region: "cn",
    authMode: "subscription_key",
    providerType: "custom",
    baseUrl: "https://api.kimi.com/coding/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: {
        baseUrl: "https://api.kimi.com/coding",
        policy: "verbatim",
        authStyle: "x-api-key",
      },
    },
    suggestedModels: ["kimi-for-coding"],
    suggestedTimeoutMs: 90_000,
    status: "beta",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (Kimi For Coding)",
    reviewedAt: "2026-12-29",
    notes: "Kimi For Coding subscription endpoint using subscription API Key.",
  },
  {
    id: "minimax",
    vendor: "minimax",
    vendorLabel: "MiniMax",
    label: "MiniMax Global (API Key)",
    category: "china",
    region: "global",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.minimax.io/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: { baseUrl: "https://api.minimax.io/anthropic", policy: "verbatim" },
    },
    suggestedModels: ["minimax-m4", "minimax-m3.1-flash"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source:
      ".trellis/tasks/09-07-upstream-adapter-optimization/research/industry-survey-2.md §1#2（platform.minimax.io）",
    reviewedAt: "2026-09-15",
    notes: "International MiniMax endpoint (platform.minimax.io).",
  },
  {
    id: "minimax-cn",
    vendor: "minimax",
    vendorLabel: "MiniMax",
    label: "MiniMax CN (API Key)",
    category: "china",
    region: "cn",
    authMode: "api_key",
    providerType: "custom",
    baseUrl: "https://api.minimaxi.com/v1",
    faces: {
      chat: { policy: "verbatim" },
      messages: { baseUrl: "https://api.minimaxi.com/anthropic", policy: "verbatim" },
    },
    suggestedModels: ["minimax-m4", "minimax-m3.1-flash"],
    suggestedTimeoutMs: 60_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (MiniMax CN)",
    reviewedAt: "2026-12-29",
    notes: "China mainland MiniMax endpoint (api.minimaxi.com).",
  },

  // ---------- Fallback / Gateway ----------
  {
    id: "cf-ai-gateway",
    vendor: "cf-ai-gateway",
    vendorLabel: "CF AI Gateway",
    label: "Cloudflare AI Gateway (Fallback)",
    category: "fallback",
    region: "global",
    authMode: "gateway",
    providerType: "custom",
    baseUrl: "https://gateway.ai.cloudflare.com/v1/ACCOUNT_ID/GATEWAY_ID/compat",
    urlTemplate:
      "https://gateway.ai.cloudflare.com/v1/{accountId}/{gatewayId}/{targetProvider}",
    templateFields: [
      {
        key: "accountId",
        label: "Cloudflare Account ID",
        placeholder: "e.g. 0123456789abcdef0123456789abcdef",
        required: true,
        kind: "text",
      },
      {
        key: "gatewayId",
        label: "AI Gateway Name / ID",
        placeholder: "e.g. my-ai-gateway",
        required: true,
        kind: "text",
      },
      {
        key: "targetProvider",
        label: "Target Upstream Provider",
        required: true,
        kind: "select",
        defaultValue: "compat",
        options: [
          { value: "compat", label: "Universal / OpenAI-Compatible (compat)" },
          { value: "openai", label: "OpenAI (openai)" },
          { value: "anthropic", label: "Anthropic (anthropic)" },
          { value: "google-ai-studio", label: "Google Gemini (google-ai-studio)" },
        ],
      },
      {
        key: "cfAigToken",
        label: "CF AI Gateway Token (optional, for Authenticated Gateway)",
        placeholder: "Optional cf-aig-authorization Bearer token",
        required: false,
        kind: "secret",
      },
    ],
    faces: {
      chat: { policy: "verbatim" },
    },
    suggestedTimeoutMs: 90_000,
    status: "ready",
    source: ".trellis/tasks/12-29-provider-vendor-presets/prd.md §R1 (CF AI Gateway)",
    reviewedAt: "2026-12-29",
    notes:
      "Fill Account ID, Gateway ID, and Target Provider to auto-build the Cloudflare AI Gateway endpoint URL. If Authenticated Gateway is enabled, enter CF AI Gateway Token to inject cf-aig-authorization header.",
  },
];
