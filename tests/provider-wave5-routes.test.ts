// Wave 5 管理路由集成测试：POST /api/providers/:id/fetch-models 与 POST /api/providers/:id/reset-circuit。
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../src/db";
import { providers } from "../src/db/schema";
import { encryptSecret } from "../src/lib/security";
import { isCircuitOpen, openCircuit, resetOpenSuppressionForTest } from "../src/lib/provider-router";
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

afterEach(async () => {
  vi.unstubAllGlobals();
  resetOpenSuppressionForTest();
  await clearKv();
});

async function setupAdminCookie(tag: string): Promise<string> {
  const userId = await setupUser(`admin-w5-${tag}-${Date.now()}@example.com`, 10, "admin");
  const token = await createSession(userId);
  return sessionCookie(token);
}

async function setupMemberCookie(tag: string): Promise<string> {
  const userId = await setupUser(`member-w5-${tag}-${Date.now()}@example.com`, 10, "member");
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
      name: `w5-${opts.type}-${crypto.randomUUID().slice(0, 8)}`,
      type: opts.type,
      baseUrl: opts.baseUrl,
      apiKeyEnc,
      apiKeyPrefix: opts.apiKey.slice(0, 8),
      models: JSON.stringify({ "m-1": "m-1" }),
      protocols: opts.protocols ?? null,
    })
    .returning({ id: providers.id });
  if (!inserted) {
    throw new Error("failed to insert provider");
  }
  return inserted.id;
}

describe("POST /api/providers/:id/fetch-models", () => {
  it("OpenAI / custom 上游：发 GET /models + Bearer，返回去重排序后的模型列表", async () => {
    const cookie = await setupAdminCookie("openai-models");
    const id = await insertProvider({
      type: "openai",
      baseUrl: "https://api.example.com/v1/",
      apiKey: "sk-openai-models-key",
    });

    let seenUrl = "";
    let seenAuth = "";
    let seenMethod = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(input);
        seenMethod = init?.method ?? "";
        seenAuth = new Headers(init?.headers).get("authorization") ?? "";
        return Response.json({
          data: [{ id: "gpt-4o" }, { id: "gpt-4.1" }, { id: "gpt-4o" }, { id: "" }],
        });
      }),
    );

    const res = await selfFetch(`http://localhost/api/providers/${id}/fetch-models`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    expect(seenMethod).toBe("GET");
    expect(seenUrl).toBe("https://api.example.com/v1/models");
    expect(seenAuth).toBe("Bearer sk-openai-models-key");
    const body = (await res.json()) as { success: boolean; models: string[] };
    expect(body).toEqual({ success: true, models: ["gpt-4.1", "gpt-4o"] });
  });

  it("Gemini 上游：发 x-goog-api-key，剥离 models/ 前缀", async () => {
    const cookie = await setupAdminCookie("gemini-models");
    const id = await insertProvider({
      type: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: "AIza-gemini-key",
    });

    let seenUrl = "";
    let seenKey = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(input);
        seenKey = new Headers(init?.headers).get("x-goog-api-key") ?? "";
        return Response.json({
          models: [
            { name: "models/gemini-2.5-pro" },
            { name: "models/gemini-2.5-flash" },
          ],
        });
      }),
    );

    const res = await selfFetch(`http://localhost/api/providers/${id}/fetch-models`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    expect(seenUrl).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000");
    expect(seenKey).toBe("AIza-gemini-key");
    const body = (await res.json()) as { success: boolean; models: string[] };
    expect(body).toEqual({ success: true, models: ["gemini-2.5-flash", "gemini-2.5-pro"] });
  });

  it("Anthropic 上游：带 /v1 与不带 /v1 均拼出单 /v1/models，携带 x-api-key 与 anthropic-version", async () => {
    const cookie = await setupAdminCookie("anthropic-models");
    const idBare = await insertProvider({
      type: "anthropic",
      baseUrl: "https://api.anthropic.com",
      apiKey: "sk-ant-bare",
    });
    const idV1 = await insertProvider({
      type: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      apiKey: "sk-ant-v1",
    });

    const seen: Array<{ url: string; key: string; ver: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const h = new Headers(init?.headers);
        seen.push({
          url: String(input),
          key: h.get("x-api-key") ?? "",
          ver: h.get("anthropic-version") ?? "",
        });
        return Response.json({ data: [{ id: "claude-sonnet-4-5" }] });
      }),
    );

    const r1 = await selfFetch(`http://localhost/api/providers/${idBare}/fetch-models`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    const r2 = await selfFetch(`http://localhost/api/providers/${idV1}/fetch-models`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(seen).toEqual([
      { url: "https://api.anthropic.com/v1/models", key: "sk-ant-bare", ver: "2023-06-01" },
      { url: "https://api.anthropic.com/v1/models", key: "sk-ant-v1", ver: "2023-06-01" },
    ]);
  });

  it("上游非 2xx → 502；不存在的 id → 404；非管理员 → 403", async () => {
    const adminCookie = await setupAdminCookie("err-models");
    const memberCookie = await setupMemberCookie("err-models");
    const id = await insertProvider({
      type: "openai",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-err-key",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("upstream down", { status: 503 })),
    );

    const upstreamErr = await selfFetch(`http://localhost/api/providers/${id}/fetch-models`, {
      method: "POST",
      headers: { Cookie: adminCookie },
    });
    expect(upstreamErr.status).toBe(502);

    const notFound = await selfFetch("http://localhost/api/providers/999999/fetch-models", {
      method: "POST",
      headers: { Cookie: adminCookie },
    });
    expect(notFound.status).toBe(404);

    const forbidden = await selfFetch(`http://localhost/api/providers/${id}/fetch-models`, {
      method: "POST",
      headers: { Cookie: memberCookie },
    });
    expect(forbidden.status).toBe(403);
  });
});

describe("POST /api/providers/:id/reset-circuit", () => {
  it("管理员调用解除断路器；不存在 → 404；非管理员 → 403", async () => {
    const adminCookie = await setupAdminCookie("reset-circuit");
    const memberCookie = await setupMemberCookie("reset-circuit");
    const id = await insertProvider({
      type: "openai",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-circuit-key",
    });

    await openCircuit(env.CACHE_KV, id, "quota");
    expect(await isCircuitOpen(env.CACHE_KV, id)).toBe(true);

    // member 被 403 拦截，且不能解除熔断
    const forbidden = await selfFetch(`http://localhost/api/providers/${id}/reset-circuit`, {
      method: "POST",
      headers: { Cookie: memberCookie },
    });
    expect(forbidden.status).toBe(403);
    expect(await isCircuitOpen(env.CACHE_KV, id)).toBe(true);

    // admin 解除熔断
    const ok = await selfFetch(`http://localhost/api/providers/${id}/reset-circuit`, {
      method: "POST",
      headers: { Cookie: adminCookie },
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ success: true });
    expect(await isCircuitOpen(env.CACHE_KV, id)).toBe(false);

    // 不存在的 provider → 404
    const notFound = await selfFetch("http://localhost/api/providers/999999/reset-circuit", {
      method: "POST",
      headers: { Cookie: adminCookie },
    });
    expect(notFound.status).toBe(404);
  });
});
