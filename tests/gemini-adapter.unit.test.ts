import { describe, expect, it } from "vitest";
import { geminiAdapter, geminiEmbedUrl, geminiGenerateUrl, parseGeminiUsage } from "../src/providers/gemini";
import { getAdapter } from "../src/providers";
import { AdapterError, type ProviderConfig } from "../src/providers/types";
import { parseResolvedEndpoints, EndpointResolutionError } from "../src/providers/endpoints";
import { buildProbeSpecs } from "../src/routes/providers/lib/probe";

const baseCfg: ProviderConfig = {
  type: "gemini",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta/",
  apiKey: "AIzaSy-test-key",
  models: {
    "gemini-2.5-pro": "gemini-2.5-pro",
    "text-embedding-004": "text-embedding-004",
  },
};

async function readStreamToString(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

describe("geminiAdapter", () => {
  it("registers in adapter registry and supports chat + embeddings only", () => {
    expect(getAdapter("gemini")).toBe(geminiAdapter);
    expect(geminiAdapter.supports("chat")).toBe(true);
    expect(geminiAdapter.supports("embeddings")).toBe(true);
    expect(geminiAdapter.supports("completions")).toBe(false);
  });

  it("constructs URLs cleanly without trailing slash duplication", () => {
    expect(geminiGenerateUrl("https://generativelanguage.googleapis.com/v1beta/", "gemini-2.5-pro", false)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent",
    );
    expect(geminiGenerateUrl("https://generativelanguage.googleapis.com/v1beta", "gemini-2.5-pro", true)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse",
    );
    expect(geminiEmbedUrl("https://generativelanguage.googleapis.com/v1beta/", "text-embedding-004", false)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent",
    );
    expect(geminiEmbedUrl("https://generativelanguage.googleapis.com/v1beta", "text-embedding-004", true)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents",
    );
  });

  it("resolves endpoints for type=gemini and rejects declared protocols", () => {
    const resolved = parseResolvedEndpoints({
      type: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/",
      protocols: null,
    });
    expect(resolved).toHaveLength(2);
    expect(resolved[0]).toMatchObject({
      face: "chat",
      dialect: "gemini",
      authStyle: "x-goog-api-key",
      policy: "convert",
      streamPassthrough: false,
    });
    expect(resolved[1]).toMatchObject({
      face: "embeddings",
      dialect: "gemini",
      authStyle: "x-goog-api-key",
      policy: "convert",
    });

    expect(() =>
      parseResolvedEndpoints({
        type: "gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        protocols: JSON.stringify({ chat: { policy: "verbatim" } }),
      }),
    ).toThrow(EndpointResolutionError);
  });

  it("builds chat request with systemInstruction, tools, tool_choice, response_format, and x-goog-api-key", () => {
    const req = geminiAdapter.buildRequest(
      {
        kind: "chat",
        model: "gemini-2.5-pro",
        stream: false,
        body: {
          model: "gemini-2.5-pro",
          temperature: 0.3,
          max_tokens: 512,
          reasoning_effort: "low",
          response_format: {
            type: "json_schema",
            json_schema: { name: "out", schema: { type: "object", properties: { ok: { type: "boolean" } } } },
          },
          messages: [
            { role: "system", content: "You are helpful." },
            { role: "user", content: "Check weather in Tokyo" },
            {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "get_weather", arguments: '{"city":"Tokyo"}' },
                },
              ],
            },
            { role: "tool", tool_call_id: "call_1", content: '{"temp":22}' },
          ],
          tools: [
            {
              type: "function",
              function: {
                name: "get_weather",
                description: "Get city weather",
                parameters: { type: "object", properties: { city: { type: "string" } } },
              },
            },
          ],
          tool_choice: { type: "function", function: { name: "get_weather" } },
        },
      },
      baseCfg,
    );

    expect(req.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent",
    );
    const headers = req.init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("AIzaSy-test-key");
    expect(headers["Authorization"]).toBeUndefined();

    const parsed = JSON.parse(String(req.init.body)) as Record<string, unknown>;
    expect(parsed["systemInstruction"]).toEqual({ parts: [{ text: "You are helpful." }] });
    expect(parsed["contents"]).toEqual([
      { role: "user", parts: [{ text: "Check weather in Tokyo" }] },
      {
        role: "model",
        parts: [
          {
            functionCall: { name: "get_weather", args: { city: "Tokyo" } },
            thoughtSignature: "skip_thought_signature_validator",
          },
        ],
      },
      { role: "user", parts: [{ functionResponse: { name: "get_weather", response: { temp: 22 } } }] },
    ]);
    expect(parsed["toolConfig"]).toEqual({
      functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["get_weather"] },
    });
    expect(parsed["generationConfig"]).toEqual({
      temperature: 0.3,
      maxOutputTokens: 512,
      responseMimeType: "application/json",
      responseSchema: { type: "object", properties: { ok: { type: "boolean" } } },
      thinkingConfig: { includeThoughts: true, thinkingBudget: 1024 },
    });
  });

  it("throws AdapterError on completions kind or unresolvable tool message", () => {
    expect(() =>
      geminiAdapter.buildRequest(
        { kind: "completions", model: "gemini-2.5-pro", stream: false, body: { prompt: "hi" } },
        baseCfg,
      ),
    ).toThrow(AdapterError);

    expect(() =>
      geminiAdapter.buildRequest(
        {
          kind: "chat",
          model: "gemini-2.5-pro",
          stream: false,
          body: { messages: [{ role: "tool", tool_call_id: "unknown", content: "{}" }] },
        },
        baseCfg,
      ),
    ).toThrow(AdapterError);
  });

  it("transforms non-streaming response including thoughts, tool_calls, and usageMetadata", () => {
    const upstream = {
      responseId: "resp-123",
      modelVersion: "gemini-2.5-pro",
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              { text: "Let me think...", thought: true },
              { text: "Calling tool now." },
              { functionCall: { name: "get_weather", args: { city: "Tokyo" } } },
            ],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: {
        promptTokenCount: 100,
        candidatesTokenCount: 40,
        thoughtsTokenCount: 25,
        cachedContentTokenCount: 60,
      },
    };

    const usage = parseGeminiUsage(upstream);
    expect(usage).toEqual({
      promptTokens: 100,
      completionTokens: 65,
      cachedTokens: 60,
    });

    const out = geminiAdapter.transformResponse?.(upstream) as Record<string, unknown>;
    expect(out["id"]).toBe("resp-123");
    expect(out["object"]).toBe("chat.completion");
    const choices = out["choices"] as Array<Record<string, unknown>>;
    expect(choices[0]?.["finish_reason"]).toBe("tool_calls");
    expect(choices[0]?.["message"]).toEqual({
      role: "assistant",
      content: "Calling tool now.",
      reasoning_content: "Let me think...",
      tool_calls: [
        {
          id: "call_gemini_0",
          type: "function",
          function: { name: "get_weather", arguments: '{"city":"Tokyo"}' },
        },
      ],
    });
    expect(out["usage"]).toEqual({
      prompt_tokens: 100,
      completion_tokens: 65,
      total_tokens: 165,
      prompt_tokens_details: { cached_tokens: 60 },
    });
  });

  it("transforms streaming Gemini SSE into OpenAI SSE chunks with final usage and [DONE]", async () => {
    const encoder = new TextEncoder();
    const ssePayload = [
      `data: ${JSON.stringify({
        responseId: "resp-s1",
        modelVersion: "gemini-2.5-pro",
        candidates: [{ content: { parts: [{ text: "Step 1", thought: true }] } }],
      })}\n\n`,
      `data: ${JSON.stringify({
        responseId: "resp-s1",
        modelVersion: "gemini-2.5-pro",
        candidates: [{ content: { parts: [{ text: "Hello " }] } }],
      })}\n\n`,
      `data: ${JSON.stringify({
        responseId: "resp-s1",
        modelVersion: "gemini-2.5-pro",
        candidates: [{ content: { parts: [{ text: "world!" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3 },
      })}\n\n`,
    ].join("");

    const upstreamStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(ssePayload));
        controller.close();
      },
    });

    const outStream = geminiAdapter.transformStreamToOpenAI(upstreamStream);
    const outText = await readStreamToString(outStream);
    expect(outText).toContain('"reasoning_content":"Step 1"');
    expect(outText).toContain('"content":"Hello "');
    expect(outText).toContain('"content":"world!"');
    expect(outText).toContain('"finish_reason":"stop"');
    expect(outText).toContain('"prompt_tokens":10');
    expect(outText).toContain('"completion_tokens":8');
    expect(outText.trimEnd().endsWith("data: [DONE]")).toBe(true);
  });

  it("builds embeddings request & transforms response", () => {
    const req = geminiAdapter.buildRequest(
      { kind: "embeddings", model: "text-embedding-004", stream: false, body: { input: ["a", "b"] } },
      baseCfg,
    );
    expect(req.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents",
    );
    const out = geminiAdapter.transformResponse?.({
      embeddings: [{ values: [0.1, 0.2] }, { values: [0.3, 0.4] }],
    }) as Record<string, unknown>;
    expect(out["object"]).toBe("list");
    expect(out["data"]).toEqual([
      { object: "embedding", index: 0, embedding: [0.1, 0.2] },
      { object: "embedding", index: 1, embedding: [0.3, 0.4] },
    ]);
  });

  it("builds probe specs with x-goog-api-key and model-qualified URLs", () => {
    const resolved = parseResolvedEndpoints({
      type: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      protocols: null,
    });
    const specs = buildProbeSpecs(baseCfg, "gemini-2.5-pro", resolved);
    expect(specs).toHaveLength(2);
    expect(specs[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent",
    );
    expect(specs[0]?.headers["x-goog-api-key"]).toBe("AIzaSy-test-key");
    expect(specs[1]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:embedContent",
    );
  });
});
