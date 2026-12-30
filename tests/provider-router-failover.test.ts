// Wave 5 调度与多跳故障转移测试（12-29-relay-platform-parity-magpie-newapi）。
import { env } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/billing-queue", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/lib/billing-queue")>();
  return { ...mod, sendBillingEvent: vi.fn().mockResolvedValue(undefined) };
});

import { createDb } from "../src/db";
import { providers } from "../src/db/schema";
import { encryptSecret } from "../src/lib/security";
import {
  buildAttemptPlan,
  isCircuitOpen,
  openCircuit,
  pickHealthyProvider,
  readCircuit,
  resetCircuit,
  resetOpenSuppressionForTest,
  type RouteCandidate,
} from "../src/lib/provider-router";
import {
  applyMigrations,
  clearKv,
  createSession,
  selfFetch,
  sessionCookie,
  setupKey,
  setupPrice,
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

describe("Wave 5: 优先级分层、多跳计划、会话亲和与熔断重置", () => {
  it("优先命中高 priority 梯队，仅当高梯队全断路时才降级到低梯队（如 CF AI Gateway 兜底）", async () => {
    const candidates: RouteCandidate[] = [
      { providerId: 1, weight: 1, priority: 100, routeGroup: "coding" },
      { providerId: 2, weight: 1, priority: 50, routeGroup: "default" },
      { providerId: 3, weight: 1, priority: -10, routeGroup: "fallback" },
    ];

    const openSet = new Set<number>();
    const isOpen = async (id: number) => openSet.has(id);

    const p1 = await pickHealthyProvider(candidates, "sess-abc", isOpen);
    expect(p1?.providerId).toBe(1);

    openSet.add(1);
    const p2 = await pickHealthyProvider(candidates, "sess-abc", isOpen);
    expect(p2?.providerId).toBe(2);

    openSet.add(2);
    const p3 = await pickHealthyProvider(candidates, "sess-abc", isOpen);
    expect(p3?.providerId).toBe(3);

    openSet.add(3);
    const p4 = await pickHealthyProvider(candidates, "sess-abc", isOpen);
    expect(p4).toBeNull();
  });

  it("buildAttemptPlan 按 priority 降序构造最多 3 跳计划", async () => {
    const candidates: RouteCandidate[] = [
      { providerId: 10, weight: 1, priority: -10 },
      { providerId: 20, weight: 1, priority: 100 },
      { providerId: 30, weight: 1, priority: 50 },
      { providerId: 40, weight: 1, priority: 0 },
    ];

    const plan = await buildAttemptPlan(candidates, "session-xyz", async () => false, 3);
    expect(plan.map((c) => c.providerId)).toEqual([20, 30, 40]);
  });

  it("同 session affinitySeed 稳定命中同一候选", async () => {
    const candidates: RouteCandidate[] = [
      { providerId: 1, weight: 1, priority: 10 },
      { providerId: 2, weight: 1, priority: 10 },
      { providerId: 3, weight: 1, priority: 10 },
    ];
    const first = await pickHealthyProvider(candidates, "prompt-cache-key-42", async () => false);
    const second = await pickHealthyProvider(candidates, "prompt-cache-key-42", async () => false);
    expect(first?.providerId).toBe(second?.providerId);
  });

  it("支持 auth/quota 长冷却及 resetCircuit 手动解除熔断", async () => {
    await openCircuit(env.CACHE_KV, 99, "quota");
    expect(await isCircuitOpen(env.CACHE_KV, 99)).toBe(true);
    const detail = await readCircuit(env.CACHE_KV, 99);
    expect(detail?.reason).toBe("quota");

    await resetCircuit(env.CACHE_KV, 99);
    expect(await isCircuitOpen(env.CACHE_KV, 99)).toBe(false);
  });

  it("端到端 /v1/chat/completions 三跳优先级降级（P100 500 → P50 429 → P-10 200），随后经 /reset-circuit 恢复 P100", async () => {
    const model = `failover-e2e-${Date.now()}`;
    const userId = await setupUser(`failover-user-${Date.now()}@example.com`, 10);
    const { plaintext } = await setupKey(userId);
    const adminId = await setupUser(`failover-admin-${Date.now()}@example.com`, 10, "admin");
    const adminCookie = sessionCookie(await createSession(adminId));
    await setupPrice(model, 1, 2, 0, 0, 0);

    const db = createDb(env);
    const keyEnc = await encryptSecret("sk-failover-test", env.GATEWAY_SECRET_KEY);
    const insertTier = async (label: string, baseUrl: string, priority: number): Promise<number> => {
      const [row] = await db
        .insert(providers)
        .values({
          name: `tier-${label}-${crypto.randomUUID().slice(0, 6)}`,
          type: "openai",
          baseUrl,
          apiKeyEnc: keyEnc,
          apiKeyPrefix: "sk-failo",
          models: JSON.stringify({ [model]: model }),
          priority,
          routeGroup: label,
        })
        .returning({ id: providers.id });
      if (!row) throw new Error(`failed to insert ${label}`);
      return row.id;
    };

    const p100Id = await insertTier("primary", "https://tier-p100.example/v1", 100);
    const p50Id = await insertTier("secondary", "https://tier-p50.example/v1", 50);
    await insertTier("fallback", "https://tier-fallback.example/v1", -10);

    let p100Healthy = false;
    const calledUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.startsWith("https://tier-p100.example/")) {
          if (!p100Healthy) {
            return new Response("primary boom", { status: 500 });
          }
          return Response.json({
            id: "chatcmpl-p100",
            object: "chat.completion",
            created: 1700000000,
            model,
            choices: [{ index: 0, message: { role: "assistant", content: "from-p100" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          });
        }
        if (url.startsWith("https://tier-p50.example/")) {
          return new Response("rate limited", { status: 429 });
        }
        return Response.json({
          id: "chatcmpl-fallback",
          object: "chat.completion",
          created: 1700000000,
          model,
          choices: [{ index: 0, message: { role: "assistant", content: "from-fallback" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        });
      }),
    );

    // 第 1 次请求：P100(500) → P50(429) → fallback(200)
    const r1 = await selfFetch("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "hi 1" }], stream: false }),
    });
    expect(r1.status).toBe(200);
    const d1 = (await r1.json()) as { choices: Array<{ message: { content: string } }> };
    expect(d1.choices[0]?.message.content).toBe("from-fallback");
    expect(calledUrls).toEqual([
      "https://tier-p100.example/v1/chat/completions",
      "https://tier-p50.example/v1/chat/completions",
      "https://tier-fallback.example/v1/chat/completions",
    ]);
    expect(await isCircuitOpen(env.CACHE_KV, p100Id)).toBe(true);
    expect(await isCircuitOpen(env.CACHE_KV, p50Id)).toBe(true);

    // 第 2 次请求：P100/P50 均已断路，直接命中 fallback（仅发 1 次上游调用）
    calledUrls.length = 0;
    const r2 = await selfFetch("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "hi 2" }], stream: false }),
    });
    expect(r2.status).toBe(200);
    expect(calledUrls).toEqual(["https://tier-fallback.example/v1/chat/completions"]);

    // 管理员手动重置 P100 断路器后，第 3 次请求恢复命中 P100
    p100Healthy = true;
    const resetRes = await selfFetch(`http://localhost/api/providers/${p100Id}/reset-circuit`, {
      method: "POST",
      headers: { Cookie: adminCookie },
    });
    expect(resetRes.status).toBe(200);

    calledUrls.length = 0;
    const r3 = await selfFetch("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "hi 3" }], stream: false }),
    });
    expect(r3.status).toBe(200);
    const d3 = (await r3.json()) as { choices: Array<{ message: { content: string } }> };
    expect(d3.choices[0]?.message.content).toBe("from-p100");
    expect(calledUrls).toEqual(["https://tier-p100.example/v1/chat/completions"]);
  });
});
