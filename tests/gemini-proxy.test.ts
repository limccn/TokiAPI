// Google Gemini 上游集成测试（Wave 1：12-29-upstream-gemini-protocol-adaptation）。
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

const MODEL = "gemini-2.5-pro";

beforeAll(async () => {
  await applyMigrations();
  await clearKv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(sendBillingEvent).mockClear();
});

async function insertGeminiProvider(model: string, apiKey: string): Promise<void> {
  const db = createDb(env);
  const apiKeyEnc = await encryptSecret(apiKey, env.GATEWAY_SECRET_KEY);
  await db.insert(providers).values({
    name: `google-gemini-${crypto.randomUUID().slice(0, 8)}`,
    type: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiKeyEnc,
    apiKeyPrefix: apiKey.slice(0, 10),
    models: JSON.stringify({ [model]: "gemini-2.5-pro" }),
  });
}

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

describe("Gemini 上游代理集成", () => {
  it("非流式 /v1/chat/completions → Gemini generateContent + 计费事件", async () => {
    const model = `${MODEL}-sync`;
    const userId = await setupUser(`gemini-sync-${Date.now()}@example.com`, 10);
    const { plaintext } = await setupKey(userId);
    await setupPrice(model, 1.25, 2.5, 0.31, 10.0, 15.0);
    await insertGeminiProvider(model, "AIzaSy-integration-key");

    let seenUrl = "";
    let seenApiKey = "";
    stubUpstreamFetch((url, init) => {
      seenUrl = url;
      const headers = new Headers(init.headers);
      seenApiKey = headers.get("x-goog-api-key") ?? "";
      return Response.json({
        responseId: "gem-resp-1",
        modelVersion: "gemini-2.5-pro",
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                { text: "thinking...", thought: true },
                { text: "Hello from Gemini!" },
              ],
            },
            finishReason: "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: 120,
          candidatesTokenCount: 30,
          thoughtsTokenCount: 20,
          cachedContentTokenCount: 40,
        },
      });
    });

    const res = await selfFetch("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Say hi" }],
        stream: false,
      }),
    });

    expect(res.status).toBe(200);
    expect(seenUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent",
    );
    expect(seenApiKey).toBe("AIzaSy-integration-key");

    const data = (await res.json()) as Record<string, unknown>;
    expect(data["object"]).toBe("chat.completion");
    const choices = data["choices"] as Array<Record<string, unknown>>;
    const msg = choices[0]?.["message"] as Record<string, unknown>;
    expect(msg["content"]).toBe("Hello from Gemini!");
    expect(msg["reasoning_content"]).toBe("thinking...");

    expect(vi.mocked(sendBillingEvent)).toHaveBeenCalledTimes(1);
    const ev = vi.mocked(sendBillingEvent).mock.calls[0]?.[1] as BillingEvent;
    expect(ev.promptTokens).toBe(120);
    expect(ev.completionTokens).toBe(50);
    expect(ev.cachedTokens).toBe(40);
  });

  it("流式 /v1/chat/completions → Gemini streamGenerateContent?alt=sse → OpenAI SSE", async () => {
    const model = `${MODEL}-stream`;
    const userId = await setupUser(`gemini-stream-${Date.now()}@example.com`, 10);
    const { plaintext } = await setupKey(userId);
    await setupPrice(model, 1.25, 2.5, 0.31, 10.0, 15.0);
    await insertGeminiProvider(model, "AIzaSy-stream-key");

    let seenUrl = "";
    stubUpstreamFetch((url) => {
      seenUrl = url;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                responseId: "gem-s1",
                modelVersion: "gemini-2.5-pro",
                candidates: [{ content: { parts: [{ text: "Hi " }] } }],
              })}\n\n`,
            ),
          );
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                responseId: "gem-s1",
                modelVersion: "gemini-2.5-pro",
                candidates: [{ content: { parts: [{ text: "Gemini" }] }, finishReason: "STOP" }],
                usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 10 },
              })}\n\n`,
            ),
          );
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    });

    const res = await selfFetch("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${plaintext}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Stream hi" }],
        stream: true,
      }),
    });

    expect(res.status).toBe(200);
    expect(seenUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse",
    );
    const text = await res.text();
    expect(text).toContain('"content":"Hi "');
    expect(text).toContain('"content":"Gemini"');
    expect(text).toContain("data: [DONE]");
  });
});
