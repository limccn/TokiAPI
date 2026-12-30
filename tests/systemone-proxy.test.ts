// TypeSafe AI Jev (System One) 决策模型上下游集成测试（Wave 4）。
import { env } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/billing-queue", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/lib/billing-queue")>();
  return { ...mod, sendBillingEvent: vi.fn().mockResolvedValue(undefined) };
});

import { createDb } from "../src/db";
import { providers } from "../src/db/schema";
import { encryptSecret } from "../src/lib/security";
import { sendBillingEvent, type BillingEvent } from "../src/lib/billing-queue";
import {
  applyMigrations,
  clearKv,
  selfFetch,
  setupKey,
  setupPrice,
  setupUser,
} from "./helpers";

beforeAll(async () => {
  await applyMigrations();
  await clearKv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(sendBillingEvent).mockClear();
});

async function insertTypeSafeProvider(internalModel: string, upstreamModel: string): Promise<void> {
  const db = createDb(env);
  const apiKeyEnc = await encryptSecret("ts-live-secret", env.GATEWAY_SECRET_KEY);
  await db.insert(providers).values({
    name: `typesafe-jev-${crypto.randomUUID().slice(0, 8)}`,
    type: "custom",
    baseUrl: "https://api.typesafe.ai/v1",
    apiKeyEnc,
    apiKeyPrefix: "ts-live-se",
    models: JSON.stringify({ [internalModel]: upstreamModel }),
    protocols: JSON.stringify({ systemone: { policy: "verbatim" } }),
    preset: "typesafe-jev",
  });
}

describe("POST /v1/systemone (TypeSafe AI Jev)", () => {
  it("forwards state+questions verbatim to /v1/systemone, masks model, and bills input tokens", async () => {
    const internalModel = "jev-internal";
    const userId = await setupUser(`jev-${Date.now()}@example.com`, 10);
    const { plaintext } = await setupKey(userId);
    await setupPrice(internalModel, 0.5, 0.5, 0, 0, 0);
    await insertTypeSafeProvider(internalModel, "jev-latest");

    let seenUrl = "";
    let seenAuth = "";
    let seenBody: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(input);
        const h = new Headers(init?.headers);
        seenAuth = h.get("authorization") ?? "";
        seenBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return Response.json({
          model: "jev-latest",
          answers: {
            is_urgent: { type: "noul", noul: 0.98 },
            department: { type: "choice", choice: "billing", confidence: 0.95 },
          },
          usage: {
            input_tokens: 150,
            output_tokens: 14,
          },
        });
      }),
    );

    const res = await selfFetch("http://localhost/v1/systemone", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({
        model: internalModel,
        state: "I was charged twice for my subscription.",
        questions: {
          is_urgent: { type: "noul", instructions: "Is this urgent?" },
          department: {
            type: "choice",
            instructions: "Route to team",
            criteria: { billing: "Charges", support: "General" },
          },
        },
      }),
    });

    expect(res.status).toBe(200);
    expect(seenUrl).toBe("https://api.typesafe.ai/v1/systemone");
    expect(seenAuth).toBe("Bearer ts-live-secret");
    expect(seenBody["model"]).toBe("jev-latest");

    const data = (await res.json()) as Record<string, unknown>;
    expect(data["model"]).toBe(internalModel);
    expect(data["answers"]).toEqual({
      is_urgent: { type: "noul", noul: 0.98 },
      department: { type: "choice", choice: "billing", confidence: 0.95 },
    });

    expect(vi.mocked(sendBillingEvent)).toHaveBeenCalledTimes(1);
    const ev = vi.mocked(sendBillingEvent).mock.calls[0]?.[1] as BillingEvent;
    expect(ev.promptTokens).toBe(150);
    expect(ev.completionTokens).toBe(14);
  });

  it("rejects stream=true with 400", async () => {
    const userId = await setupUser(`jev-stream-${Date.now()}@example.com`, 10);
    const { plaintext } = await setupKey(userId);

    const res = await selfFetch("http://localhost/v1/systemone", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({
        model: "jev-latest",
        state: "hello",
        questions: { ok: { type: "noul", instructions: "ok?" } },
        stream: true,
      }),
    });

    expect(res.status).toBe(400);
  });
});
