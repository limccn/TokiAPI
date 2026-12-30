// 从 vendor / preset / baseUrl / type 推断规范厂商标识（纯函数，无 JSX 依赖）。

export function inferVendorKey(input: {
  vendor?: string | null;
  preset?: string | null;
  baseUrl?: string | null;
  type?: string | null;
}): string {
  const raw = (input.vendor ?? input.preset ?? "").toLowerCase();
  if (raw.includes("openai") || raw.includes("chatgpt")) return "openai";
  if (raw.includes("anthropic") || raw.includes("claude")) return "anthropic";
  if (raw.includes("google") || raw.includes("gemini")) return "google";
  if (raw.includes("xai") || raw.includes("grok")) return "xai";
  if (raw.includes("copilot") || raw.includes("github")) return "github-copilot";
  if (raw.includes("typesafe") || raw.includes("jev")) return "typesafe";
  if (raw.includes("openrouter")) return "openrouter";
  if (raw.includes("b.ai")) return "b.ai";
  if (raw.includes("deepseek")) return "deepseek";
  if (raw.includes("zcode") || raw.includes("z.ai") || raw.includes("glm")) return "zcode";
  if (raw.includes("kimi") || raw.includes("moonshot")) return "kimi";
  if (raw.includes("minimax")) return "minimax";
  if (raw.includes("cf-ai-gateway") || raw.includes("cloudflare")) return "cf-ai-gateway";
  if (raw === "other" || raw === "custom") return "other";

  const url = (input.baseUrl ?? "").toLowerCase();
  if (url.includes("openai.com")) return "openai";
  if (url.includes("anthropic.com")) return "anthropic";
  if (url.includes("googleapis.com")) return "google";
  if (url.includes("api.x.ai")) return "xai";
  if (url.includes("githubcopilot.com")) return "github-copilot";
  if (url.includes("typesafe.ai")) return "typesafe";
  if (url.includes("openrouter.ai")) return "openrouter";
  if (url.includes("b.ai")) return "b.ai";
  if (url.includes("deepseek.com")) return "deepseek";
  if (url.includes("z.ai") || url.includes("bigmodel.cn")) return "zcode";
  if (url.includes("moonshot.") || url.includes("kimi.com")) return "kimi";
  if (url.includes("minimax")) return "minimax";
  if (url.includes("gateway.ai.cloudflare.com")) return "cf-ai-gateway";

  if (input.type === "gemini") return "google";
  if (input.type === "anthropic") return "anthropic";
  if (input.type === "openai") return "openai";
  return "other";
}
