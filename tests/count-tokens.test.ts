// Anthropic /v1/messages/count_tokens 透传端点测试（12-24-anthropic-claude-code-adaptation，A-P0-1 / AC1）。
// 覆盖：三条路径透传、模型映射、anthropic-beta 转发、httpOptions Bearer 覆盖、
// D1（仅 openai 候选 → Anthropic 形态 404）、D2（仅取首个 anthropic 候选不做故障转移）、
// 401/404/非 2xx 错误伪装、零计费副作用（request_logs/balance 不变）。
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { env } from "cloudflare:test";
import { createDb } from "../src/db";
import { providers } from "../src/db/schema";
import { encryptSecret } from "../src/lib/security";
import {
  applyMigrations,
  clearKv,
  countTxByType,
  getBalance,
  latestLogStatus,
  selfFetch,
  setupKey,
  setupProviderWithModel,
  setupUser,
} from "./helpers";

beforeAll(async () => {
  await applyMigrations();
  await clearKv();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubUpstreamFetch(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      handler(String(input), init ?? {}),
    ),
  );
}

async function upsertProvider(params: {
  name: string;
  type: "anthropic" | "openai" | "custom";
  baseUrl: string;
  models: Record<string, string>;
  protocols?: string | null;
  httpOptions?: Record<string, unknown> | null;
}): Promise<number> {
  const db = createDb(env);
  const apiKeyEnc = await encryptSecret("sk-ct-secret", env.GATEWAY_SECRET_KEY);
  const httpOptionsEnc =
    params.httpOptions != null
      ? await encryptSecret(JSON.stringify(params.httpOptions), env.GATEWAY_SECRET_KEY)
      : null;
  const existing = await db.query.providers.findFirst({
    where: eq(providers.name, params.name),
    columns: { id: true },
  });
  if (existing) {
    await db
      .update(providers)
      .set({
        type: params.type,
        baseUrl: params.baseUrl,
        apiKeyEnc,
        httpOptionsEnc,
        models: JSON.stringify(params.models),
        protocols: params.protocols ?? null,
        enabled: true,
      })
      .where(eq(providers.id, existing.id));
    return existing.id;
  }
  const inserted = await db
    .insert(providers)
    .values({
      name: params.name,
      type: params.type,
      baseUrl: params.baseUrl,
      apiKeyEnc,
      httpOptionsEnc,
      models: JSON.stringify(params.models),
      protocols: params.protocols ?? null,
      enabled: true,
    })
    .returning({ id: providers.id });
  const id = inserted[0]?.id;
  if (id === undefined) {
    throw new Error("Failed to insert test provider");
  }
  return id;
}

function postCountTokens(
  path: string,
  token: string,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  return selfFetch(`http://localhost${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

describe("POST count_tokens 透传端点（A-P0-1 / D1 / D2）", () => {
  it("三条路径均透传至 anthropic 上游 /v1/messages/count_tokens，替换上游模型名、转发 beta 头与 Bearer 覆盖，且零计费副作用", async () => {
    const userId = await setupUser("ct-happy@test.dev", 10);
    const { plaintext } = await setupKey(userId);
    const model = "claude-opus-5-6";
    const upstreamModel = "glm-5-upstream";

    await upsertProvider({
      name: "ct-zai-provider",
      type: "custom",
      baseUrl: "http://zai-ct.test/api/paas/v4",
      models: { [model]: upstreamModel },
      protocols: JSON.stringify({
        messages: { baseUrl: "http://zai-ct.test/api/anthropic", policy: "verbatim" },
      }),
      httpOptions: {
        headers: { Authorization: "Bearer zai-bearer-token" },
      },
    });

    const captured: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
    stubUpstreamFetch((url, init) => {
      captured.push({
        url,
        headers: new Headers(init.headers),
        body: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>,
      });
      return new Response(JSON.stringify({ input_tokens: 420 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    for (const path of [
      "/v1/messages/count_tokens",
      "/anthropic/v1/messages/count_tokens",
      "/anthropic/messages/count_tokens",
    ]) {
      const res = await postCountTokens(
        path,
        plaintext,
        { model, messages: [{ role: "user", content: "hello" }] },
        { "anthropic-beta": "token-counting-2024-11-01" },
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ input_tokens: 420 });
    }

    expect(captured).toHaveLength(3);
    for (const req of captured) {
      expect(req.url).toBe("http://zai-ct.test/api/anthropic/v1/messages/count_tokens");
      expect(req.body["model"]).toBe(upstreamModel);
      expect(req.headers.get("anthropic-beta")).toBe("token-counting-2024-11-01");
      expect(req.headers.get("authorization")).toBe("Bearer zai-bearer-token");
    }

    // 零计费副作用：不扣余额、不写 request_logs
    expect(await getBalance(userId)).toBe(10);
    expect(await countTxByType(userId, "usage")).toBe(0);
    expect(await latestLogStatus(userId)).toBeNull();
  });

  it("D1：仅 openai 方言候选 → 返回 Anthropic 形态 404 not_found_error", async () => {
    const userId = await setupUser("ct-openai-only@test.dev", 10);
    const { plaintext } = await setupKey(userId);
    const model = "openai-only-ct-model";
    await setupProviderWithModel(model);

    const res = await postCountTokens("/v1/messages/count_tokens", plaintext, {
      model,
      messages: [{ role: "user", content: "hello" }],
    });
    expect(res.status).toBe(404);
    const json = (await res.json()) as {
      type: string;
      error: { type: string; message: string };
    };
    expect(json.type).toBe("error");
    expect(json.error.type).toBe("not_found_error");
    expect(json.error.message).toContain("Anthropic-dialect");
  });

  it("D2：上游返回 404 时原样回传（不故障转移到第二个候选），并伪装上游模型名", async () => {
    const userId = await setupUser("ct-no-failover@test.dev", 10);
    const { plaintext } = await setupKey(userId);
    const model = "ct-multi-model";
    const upstreamModel = "deepseek-secret-id";

    await upsertProvider({
      name: "ct-anthropic-1",
      type: "anthropic",
      baseUrl: "http://ct-first.test",
      models: { [model]: upstreamModel },
    });
    await upsertProvider({
      name: "ct-anthropic-2",
      type: "anthropic",
      baseUrl: "http://ct-second.test",
      models: { [model]: upstreamModel },
    });

    const calledUrls: string[] = [];
    stubUpstreamFetch((url) => {
      calledUrls.push(url);
      return new Response(
        JSON.stringify({
          type: "error",
          error: {
            type: "not_found_error",
            message: `route_not_available for ${upstreamModel}`,
          },
        }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    });

    const res = await postCountTokens("/anthropic/v1/messages/count_tokens", plaintext, {
      model,
      messages: [{ role: "user", content: "hi" }],
    });
    expect(res.status).toBe(404);
    expect(calledUrls).toHaveLength(1);
    const text = await res.text();
    expect(text).toContain(model);
    expect(text).not.toContain(upstreamModel);
  });

  it("模型不存在 → 404；无鉴权 → Anthropic 形态 401", async () => {
    const userId = await setupUser("ct-404-401@test.dev", 10);
    const { plaintext } = await setupKey(userId);

    const notFound = await postCountTokens("/v1/messages/count_tokens", plaintext, {
      model: "non-existent-ct-model",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(notFound.status).toBe(404);
    const nfJson = (await notFound.json()) as { type: string; error: { type: string } };
    expect(nfJson.type).toBe("error");
    expect(nfJson.error.type).toBe("not_found_error");

    const unauth = await selfFetch("http://localhost/v1/messages/count_tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "any", messages: [] }),
    });
    expect(unauth.status).toBe(401);
    const unauthJson = (await unauth.json()) as { type: string; error: { type: string } };
    expect(unauthJson.type).toBe("error");
    expect(unauthJson.error.type).toBe("authentication_error");
  });
});
