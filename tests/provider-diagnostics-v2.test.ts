// Diagnostics V2 集成测试：model 覆盖、chat/decision/embeddings/image/video 专项探活、可用 Credit 余额查询。
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../src/db";
import { providers } from "../src/db/schema";
import { encryptSecret } from "../src/lib/security";
import {
  applyMigrations,
  clearKv,
  createSession,
  selfFetch,
  sessionCookie,
  setupUser,
} from "./helpers";

beforeAll(async () => {
  await applyMigrations();
  await clearKv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  void clearKv();
});

async function setupAdminCookie(tag: string): Promise<string> {
  const userId = await setupUser(`admin-diag-${tag}-${Date.now()}@example.com`, 10, "admin");
  const token = await createSession(userId);
  return sessionCookie(token);
}

async function insertProvider(opts: {
  type: "openai" | "anthropic" | "gemini" | "custom";
  baseUrl: string;
  apiKey: string;
  protocols?: string | null;
}): Promise<number> {
  const db = createDb(env);
  const apiKeyEnc = await encryptSecret(opts.apiKey, env.GATEWAY_SECRET_KEY);
  const [inserted] = await db
    .insert(providers)
    .values({
      name: `diag-${opts.type}-${crypto.randomUUID().slice(0, 8)}`,
      type: opts.type,
      baseUrl: opts.baseUrl,
      apiKeyEnc,
      apiKeyPrefix: opts.apiKey.slice(0, 8),
      models: JSON.stringify({ "default-model": "default-model" }),
      protocols: opts.protocols ?? null,
    })
    .returning({ id: providers.id });
  if (!inserted) {
    throw new Error("failed to insert provider");
  }
  return inserted.id;
}

describe("POST /api/providers/:id/test (model override & specialized categories)", () => {
  it("category=chat 过滤掉 embeddings 并使用手动指定的 model", async () => {
    const cookie = await setupAdminCookie("chat-override");
    const id = await insertProvider({
      type: "openai",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-chat",
    });

    const seenUrls: string[] = [];
    const seenModels: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrls.push(String(input));
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        seenModels.push(String(body["model"] ?? ""));
        return Response.json({ id: "ok" });
      }),
    );

    const res = await selfFetch(`http://localhost/api/providers/${id}/test`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4.1-mini", category: "chat" }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as { model: string; probes: Array<{ face: string }> };
    expect(data.model).toBe("gpt-4.1-mini");
    expect(data.probes.some((p) => p.face === "embeddings")).toBe(false);
    expect(seenUrls).not.toContain("https://api.example.com/v1/embeddings");
    expect(seenModels.every((m) => m === "gpt-4.1-mini")).toBe(true);
  });

  it("支持手动触发 decision / embeddings / image / video 专项测试", async () => {
    const cookie = await setupAdminCookie("specialized");
    const id = await insertProvider({
      type: "openai",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-spec",
    });

    const seen: Array<{ url: string; model: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        seen.push({ url: String(input), model: String(body["model"] ?? "") });
        return Response.json({ ok: true });
      }),
    );

    const cases: Array<{ category: string; model: string; expectedUrl: string }> = [
      { category: "decision", model: "jev-latest", expectedUrl: "https://api.example.com/v1/systemone" },
      { category: "embeddings", model: "text-embedding-3-small", expectedUrl: "https://api.example.com/v1/embeddings" },
      { category: "image", model: "gpt-image-1", expectedUrl: "https://api.example.com/v1/images/generations" },
      { category: "video", model: "sora-2", expectedUrl: "https://api.example.com/v1/videos" },
    ];

    for (const tc of cases) {
      const res = await selfFetch(`http://localhost/api/providers/${id}/test`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ model: tc.model, category: tc.category }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { model: string; probes: Array<{ ok: boolean; url: string }> };
      expect(data.model).toBe(tc.model);
      expect(data.probes).toHaveLength(1);
      expect(data.probes[0]?.ok).toBe(true);
      expect(data.probes[0]?.url).toBe(tc.expectedUrl);
    }

    expect(seen.map((s) => s.url)).toEqual(cases.map((c) => c.expectedUrl));
    expect(seen.map((s) => s.model)).toEqual(cases.map((c) => c.model));
  });
});

describe("POST /api/providers/:id/credits", () => {
  it("OpenRouter 返回 USD 剩余额度；DeepSeek 返回 CNY 余额；不支持的厂商优雅返回 supported=false", async () => {
    const cookie = await setupAdminCookie("credits");
    const orId = await insertProvider({
      type: "custom",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-or-test",
      protocols: JSON.stringify({ chat: { policy: "verbatim" } }),
    });
    const dsId = await insertProvider({
      type: "custom",
      baseUrl: "https://api.deepseek.com/v1",
      apiKey: "sk-ds-test",
      protocols: JSON.stringify({ chat: { policy: "verbatim" } }),
    });
    const oaiId = await insertProvider({
      type: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-oai-test",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://openrouter.ai/api/v1/credits") {
          return Response.json({ data: { total_credits: 25, total_usage: 3.5 } });
        }
        if (url === "https://api.deepseek.com/user/balance") {
          return Response.json({
            is_available: true,
            balance_infos: [
              { currency: "CNY", total_balance: "42.50", granted_balance: "10.00", topped_up_balance: "32.50" },
            ],
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const orRes = await selfFetch(`http://localhost/api/providers/${orId}/credits`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(orRes.status).toBe(200);
    expect(await orRes.json()).toMatchObject({
      success: true,
      supported: true,
      vendor: "OpenRouter",
      ok: true,
      currency: "USD",
      balance: 21.5,
    });

    const dsRes = await selfFetch(`http://localhost/api/providers/${dsId}/credits`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(dsRes.status).toBe(200);
    expect(await dsRes.json()).toMatchObject({
      success: true,
      supported: true,
      vendor: "DeepSeek",
      ok: true,
      currency: "CNY",
      balance: 42.5,
    });

    const oaiRes = await selfFetch(`http://localhost/api/providers/${oaiId}/credits`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(oaiRes.status).toBe(200);
    expect(await oaiRes.json()).toMatchObject({
      success: true,
      supported: false,
    });
  });

  it("b.ai 积分余额按 1,000,000 credits = $1 USD 换算，支持 /v1/balance 404 回退 /balance", async () => {
    const cookie = await setupAdminCookie("credits-bai");
    const baiId = await insertProvider({
      type: "custom",
      baseUrl: "https://api.b.ai/v1",
      apiKey: "sk-bai-test",
      protocols: JSON.stringify({ chat: { policy: "verbatim" } }),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://api.b.ai/v1/balance") {
          return new Response("not found", { status: 404 });
        }
        if (url === "https://api.b.ai/balance") {
          return Response.json({ data: { personal_balance: 12_345_600 } });
        }
        return new Response("unexpected", { status: 500 });
      }),
    );

    const res = await selfFetch(`http://localhost/api/providers/${baiId}/credits`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      success: true,
      supported: true,
      vendor: "b.ai",
      ok: true,
      currency: "USD",
      balance: 12.3456,
      details: "Raw: 12,345,600 credits (1,000,000 = $1)",
    });
  });

  it("Gemini 原生生图模型走 :generateContent + responseModalities=['IMAGE']，imagen-* 走 :predict", async () => {
    const cookie = await setupAdminCookie("gemini-image");
    const gemId = await insertProvider({
      type: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: "AIza-gem-img",
    });

    const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push({
          url: String(input),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return Response.json({ ok: true });
      }),
    );

    const nativeRes = await selfFetch(`http://localhost/api/providers/${gemId}/test`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gemini-2.5-flash-image", category: "image" }),
    });
    expect(nativeRes.status).toBe(200);

    const imagenRes = await selfFetch(`http://localhost/api/providers/${gemId}/test`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "imagen-3.0-generate-002", category: "image" }),
    });
    expect(imagenRes.status).toBe(200);

    expect(seen[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent",
    );
    expect(seen[0]?.body["generationConfig"]).toEqual({ responseModalities: ["IMAGE"] });
    expect(seen[1]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict",
    );
  });
});
