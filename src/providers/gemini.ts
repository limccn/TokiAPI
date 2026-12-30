// Google Gemini 原生协议适配器（Wave 1：12-29-upstream-gemini-protocol-adaptation）。
// 职责：OpenAI 内部请求形态 → Gemini generateContent / streamGenerateContent / embedContent；
// 上游响应（非流式 JSON / 流式 SSE）→ OpenAI 形态；usageMetadata → TokenUsage（含 thoughtsTokenCount 与 cachedContentTokenCount）。
import type {
  EndpointKind,
  InternalRequest,
  ProviderAdapter,
  ProviderConfig,
  TokenUsage,
  UpstreamRequest,
} from "./types";
import { AdapterError } from "./types";
import { resolveModelId } from "../lib/model-id";
import { applyHttpBody, buildUpstreamHeaders } from "./http-options";
import { parseOpenAiUsage } from "./openai";
import { pipeSseStream, type SseEvent, type SseFrameTransform } from "./sse-pipe";

type JsonObject = Record<string, unknown>;

const THINKING_BUDGET_BY_EFFORT: Record<string, number> = {
  minimal: 256,
  low: 1024,
  medium: 4096,
  high: 16384,
};

/** 构造 Gemini generateContent / streamGenerateContent URL（probe 与生产共用，防漂移）。 */
export function geminiGenerateUrl(
  baseUrl: string,
  upstreamModel: string,
  stream: boolean,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  const encodedModel = encodeURIComponent(upstreamModel);
  const action = stream ? "streamGenerateContent?alt=sse" : "generateContent";
  return `${base}/models/${encodedModel}:${action}`;
}

/** 构造 Gemini embedContent / batchEmbedContents URL（probe 与生产共用）。 */
export function geminiEmbedUrl(
  baseUrl: string,
  upstreamModel: string,
  batch: boolean,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  const encodedModel = encodeURIComponent(upstreamModel);
  const action = batch ? "batchEmbedContents" : "embedContent";
  return `${base}/models/${encodedModel}:${action}`;
}

function asObject(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

/** 解析 data URL（`data:<mime>;base64,<data>`）为 Gemini inlineData part。 */
function parseDataImageUrl(url: string): JsonObject {
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(url);
  if (!match) {
    throw new AdapterError(
      "Gemini adapter only supports base64 data URLs for image_url (data:<mime>;base64,...)",
    );
  }
  const mimeType = match[1];
  const data = match[2];
  if (!mimeType || !data) {
    throw new AdapterError("Invalid base64 data URL in image_url");
  }
  return { inlineData: { mimeType, data } };
}

/** OpenAI message content（string | content-parts[]）→ Gemini parts[]。 */
function convertContentToParts(content: unknown): JsonObject[] {
  if (typeof content === "string") {
    return content.length > 0 ? [{ text: content }] : [];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const parts: JsonObject[] = [];
  for (const item of content) {
    const part = asObject(item);
    if (!part) {
      continue;
    }
    if (part["type"] === "text" && typeof part["text"] === "string") {
      parts.push({ text: part["text"] });
    } else if (part["type"] === "image_url") {
      const img = asObject(part["image_url"]);
      const url = typeof img?.["url"] === "string" ? img["url"] : "";
      if (url.startsWith("data:")) {
        parts.push(parseDataImageUrl(url));
      } else if (url.length > 0) {
        parts.push({ fileData: { fileUri: url } });
      }
    }
  }
  return parts;
}

function parseJsonObjectSafe(raw: unknown): JsonObject {
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      const obj = asObject(parsed);
      return obj ?? { result: parsed };
    } catch {
      return { result: raw };
    }
  }
  const obj = asObject(raw);
  return obj ?? { result: raw ?? null };
}

function convertMessages(
  messages: unknown,
): { systemParts: JsonObject[]; contents: JsonObject[] } {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new AdapterError("messages must be a non-empty array");
  }

  // 预先收集 assistant.tool_calls 的 id → functionName 映射，供后续 role="tool" 构造 functionResponse.name
  const toolNameById = new Map<string, string>();
  for (const raw of messages) {
    const msg = asObject(raw);
    if (!msg || msg["role"] !== "assistant" || !Array.isArray(msg["tool_calls"])) {
      continue;
    }
    for (const tcRaw of msg["tool_calls"]) {
      const tc = asObject(tcRaw);
      const fn = asObject(tc?.["function"]);
      if (typeof tc?.["id"] === "string" && typeof fn?.["name"] === "string") {
        toolNameById.set(tc["id"], fn["name"]);
      }
    }
  }

  const systemParts: JsonObject[] = [];
  const contents: JsonObject[] = [];

  const pushContent = (role: "user" | "model", parts: JsonObject[]) => {
    if (parts.length === 0) {
      return;
    }
    const prev = contents[contents.length - 1];
    if (prev && prev["role"] === role && Array.isArray(prev["parts"])) {
      (prev["parts"] as JsonObject[]).push(...parts);
    } else {
      contents.push({ role, parts });
    }
  };

  for (const raw of messages) {
    const msg = asObject(raw);
    if (!msg) {
      continue;
    }
    const role = msg["role"];
    if (role === "system" || role === "developer") {
      systemParts.push(...convertContentToParts(msg["content"]));
      continue;
    }
    if (role === "user") {
      pushContent("user", convertContentToParts(msg["content"]));
      continue;
    }
    if (role === "assistant") {
      const parts = convertContentToParts(msg["content"]);
      if (Array.isArray(msg["tool_calls"])) {
        for (const tcRaw of msg["tool_calls"]) {
          const tc = asObject(tcRaw);
          const fn = asObject(tc?.["function"]);
          if (typeof fn?.["name"] !== "string") {
            continue;
          }
          const extraContent = asObject(tc?.["extra_content"]);
          const googleExtra = asObject(extraContent?.["google"]);
          const thoughtSignature =
            typeof tc?.["thought_signature"] === "string" && tc["thought_signature"].length > 0
              ? tc["thought_signature"]
              : typeof googleExtra?.["thought_signature"] === "string" &&
                  googleExtra["thought_signature"].length > 0
                ? googleExtra["thought_signature"]
                : "skip_thought_signature_validator";
          parts.push({
            functionCall: {
              name: fn["name"],
              args: parseJsonObjectSafe(fn["arguments"]),
            },
            thoughtSignature,
          });
        }
      }
      pushContent("model", parts);
      continue;
    }
    if (role === "tool") {
      const toolCallId = typeof msg["tool_call_id"] === "string" ? msg["tool_call_id"] : "";
      const name =
        toolNameById.get(toolCallId) ??
        (typeof msg["name"] === "string" && msg["name"].length > 0 ? msg["name"] : "");
      if (!name) {
        throw new AdapterError(
          `Cannot resolve function name for tool message (tool_call_id='${toolCallId}')`,
        );
      }
      pushContent("user", [
        {
          functionResponse: {
            name,
            response: parseJsonObjectSafe(msg["content"]),
          },
        },
      ]);
    }
  }

  if (contents.length === 0) {
    throw new AdapterError("At least one non-system message is required for Gemini");
  }
  return { systemParts, contents };
}

function convertTools(
  tools: unknown,
  toolChoice: unknown,
): { tools?: JsonObject[]; toolConfig?: JsonObject } {
  if (!Array.isArray(tools) || tools.length === 0) {
    return {};
  }
  const declarations: JsonObject[] = [];
  for (const raw of tools) {
    const t = asObject(raw);
    if (!t || t["type"] !== "function") {
      continue;
    }
    const fn = asObject(t["function"]);
    if (!fn || typeof fn["name"] !== "string") {
      continue;
    }
    const decl: JsonObject = { name: fn["name"] };
    if (typeof fn["description"] === "string") {
      decl["description"] = fn["description"];
    }
    if (fn["parameters"] !== undefined) {
      decl["parameters"] = fn["parameters"];
    }
    declarations.push(decl);
  }
  if (declarations.length === 0) {
    return {};
  }

  let toolConfig: JsonObject | undefined;
  if (toolChoice === "none") {
    toolConfig = { functionCallingConfig: { mode: "NONE" } };
  } else if (toolChoice === "required") {
    toolConfig = { functionCallingConfig: { mode: "ANY" } };
  } else if (toolChoice === "auto") {
    toolConfig = { functionCallingConfig: { mode: "AUTO" } };
  } else {
    const tcObj = asObject(toolChoice);
    const fnObj = asObject(tcObj?.["function"]);
    if (tcObj?.["type"] === "function" && typeof fnObj?.["name"] === "string") {
      toolConfig = {
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: [fnObj["name"]],
        },
      };
    }
  }

  return {
    tools: [{ functionDeclarations: declarations }],
    ...(toolConfig !== undefined ? { toolConfig } : {}),
  };
}

function buildGenerationConfig(body: JsonObject, cfg: ProviderConfig): JsonObject {
  const gen: JsonObject = {};
  if (typeof body["temperature"] === "number") {
    gen["temperature"] = body["temperature"];
  }
  if (typeof body["top_p"] === "number") {
    gen["topP"] = body["top_p"];
  }
  const maxOut =
    typeof body["max_completion_tokens"] === "number"
      ? body["max_completion_tokens"]
      : typeof body["max_tokens"] === "number"
        ? body["max_tokens"]
        : undefined;
  if (maxOut !== undefined) {
    gen["maxOutputTokens"] = maxOut;
  }
  if (typeof body["stop"] === "string") {
    gen["stopSequences"] = [body["stop"]];
  } else if (Array.isArray(body["stop"])) {
    const stops = body["stop"].filter((s): s is string => typeof s === "string");
    if (stops.length > 0) {
      gen["stopSequences"] = stops;
    }
  }

  const respFmt = asObject(body["response_format"]);
  if (respFmt) {
    if (respFmt["type"] === "json_object") {
      gen["responseMimeType"] = "application/json";
    } else if (respFmt["type"] === "json_schema") {
      gen["responseMimeType"] = "application/json";
      const js = asObject(respFmt["json_schema"]);
      if (js && js["schema"] !== undefined) {
        gen["responseSchema"] = js["schema"];
      }
    }
  }

  // 思考配置：仅当显式传入 reasoning_effort 或 provider 开启 thinkingMode === "adaptive" 时注入
  const effort = typeof body["reasoning_effort"] === "string" ? body["reasoning_effort"] : undefined;
  if (effort !== undefined && cfg.thinkingMode !== "off") {
    const budget = THINKING_BUDGET_BY_EFFORT[effort];
    gen["thinkingConfig"] =
      budget !== undefined
        ? { includeThoughts: true, thinkingBudget: budget }
        : { includeThoughts: true };
  } else if (cfg.thinkingMode === "adaptive") {
    gen["thinkingConfig"] = { includeThoughts: true };
  }

  return gen;
}

function buildChatRequest(req: InternalRequest, cfg: ProviderConfig): UpstreamRequest {
  const upstreamModel = resolveModelId(cfg.models, req.model).upstream;
  const { systemParts, contents } = convertMessages(req.body["messages"]);
  const { tools, toolConfig } = convertTools(req.body["tools"], req.body["tool_choice"]);
  const generationConfig = buildGenerationConfig(req.body, cfg);

  const payload: JsonObject = { contents };
  if (systemParts.length > 0) {
    payload["systemInstruction"] = { parts: systemParts };
  }
  if (tools !== undefined) {
    payload["tools"] = tools;
  }
  if (toolConfig !== undefined) {
    payload["toolConfig"] = toolConfig;
  }
  if (Object.keys(generationConfig).length > 0) {
    payload["generationConfig"] = generationConfig;
  }

  const finalBody = applyHttpBody(payload, cfg);
  return {
    url: geminiGenerateUrl(cfg.baseUrl, upstreamModel, req.stream),
    init: {
      method: "POST",
      headers: buildUpstreamHeaders(
        {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        cfg,
        req.incomingMeta,
      ),
      body: JSON.stringify(finalBody),
    },
  };
}

function buildEmbeddingsRequest(req: InternalRequest, cfg: ProviderConfig): UpstreamRequest {
  const upstreamModel = resolveModelId(cfg.models, req.model).upstream;
  const modelRef = `models/${upstreamModel}`;
  const input = req.body["input"];

  let batch = false;
  let payload: JsonObject;
  if (typeof input === "string") {
    payload = {
      model: modelRef,
      content: { parts: [{ text: input }] },
    };
  } else if (Array.isArray(input) && input.every((item) => typeof item === "string")) {
    batch = true;
    payload = {
      requests: input.map((text) => ({
        model: modelRef,
        content: { parts: [{ text }] },
      })),
    };
  } else {
    throw new AdapterError("Gemini embeddings only supports string or string[] input");
  }

  const finalBody = applyHttpBody(payload, cfg);
  return {
    url: geminiEmbedUrl(cfg.baseUrl, upstreamModel, batch),
    init: {
      method: "POST",
      headers: buildUpstreamHeaders(
        {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        cfg,
        req.incomingMeta,
      ),
      body: JSON.stringify(finalBody),
    },
  };
}

function buildRequest(req: InternalRequest, cfg: ProviderConfig): UpstreamRequest {
  if (req.kind === "chat") {
    return buildChatRequest(req, cfg);
  }
  if (req.kind === "embeddings") {
    return buildEmbeddingsRequest(req, cfg);
  }
  throw new AdapterError(`Gemini adapter does not support endpoint kind '${req.kind}'`);
}

function mapFinishReason(reason: unknown, hasToolCalls: boolean): string {
  if (hasToolCalls) {
    return "tool_calls";
  }
  switch (reason) {
    case "STOP":
      return "stop";
    case "MAX_TOKENS":
      return "length";
    case "SAFETY":
    case "RECITATION":
    case "BLOCKLIST":
    case "PROHIBITED_CONTENT":
    case "SPII":
      return "content_filter";
    default:
      return "stop";
  }
}

/** 从 Gemini 响应中解析 usageMetadata（thoughtsTokenCount 计入 completionTokens）。 */
export function parseGeminiUsage(body: unknown): TokenUsage | null {
  const obj = asObject(body);
  const meta = asObject(obj?.["usageMetadata"]);
  if (!meta) {
    return null;
  }
  const prompt = meta["promptTokenCount"];
  const candidates = meta["candidatesTokenCount"];
  const thoughts = meta["thoughtsTokenCount"];
  const cached = meta["cachedContentTokenCount"];

  const promptTokens = typeof prompt === "number" && Number.isFinite(prompt) ? prompt : 0;
  const candidateTokens =
    typeof candidates === "number" && Number.isFinite(candidates) ? candidates : 0;
  const thoughtTokens = typeof thoughts === "number" && Number.isFinite(thoughts) ? thoughts : 0;
  const cachedTokens =
    typeof cached === "number" && Number.isFinite(cached) && cached > 0 ? cached : undefined;

  if (prompt === undefined && candidates === undefined && thoughts === undefined) {
    return null;
  }
  return {
    promptTokens,
    completionTokens: candidateTokens + thoughtTokens,
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
  };
}

function toOpenAiUsageObject(usage: TokenUsage): JsonObject {
  return {
    prompt_tokens: usage.promptTokens,
    completion_tokens: usage.completionTokens,
    total_tokens: usage.promptTokens + usage.completionTokens,
    ...(usage.cachedTokens !== undefined && usage.cachedTokens > 0
      ? { prompt_tokens_details: { cached_tokens: usage.cachedTokens } }
      : {}),
  };
}

function transformEmbeddingsResponse(obj: JsonObject): JsonObject | null {
  const single = asObject(obj["embedding"]);
  if (single && Array.isArray(single["values"])) {
    return {
      object: "list",
      data: [{ object: "embedding", index: 0, embedding: single["values"] }],
      model: typeof obj["model"] === "string" ? obj["model"] : "",
      usage: { prompt_tokens: 0, total_tokens: 0 },
    };
  }
  if (Array.isArray(obj["embeddings"])) {
    const data = obj["embeddings"].map((item, index) => {
      const emb = asObject(item);
      return {
        object: "embedding",
        index,
        embedding: Array.isArray(emb?.["values"]) ? emb["values"] : [],
      };
    });
    return {
      object: "list",
      data,
      model: typeof obj["model"] === "string" ? obj["model"] : "",
      usage: { prompt_tokens: 0, total_tokens: 0 },
    };
  }
  return null;
}

function transformResponse(body: unknown): unknown {
  const obj = asObject(body);
  if (!obj) {
    return body;
  }

  const embResp = transformEmbeddingsResponse(obj);
  if (embResp !== null) {
    return embResp;
  }

  const candidates = Array.isArray(obj["candidates"]) ? obj["candidates"] : [];
  const first = asObject(candidates[0]);
  const content = asObject(first?.["content"]);
  const parts = Array.isArray(content?.["parts"]) ? content["parts"] : [];

  const textChunks: string[] = [];
  const thoughtChunks: string[] = [];
  const toolCalls: JsonObject[] = [];

  for (const rawPart of parts) {
    const part = asObject(rawPart);
    if (!part) {
      continue;
    }
    if (typeof part["text"] === "string") {
      if (part["thought"] === true) {
        thoughtChunks.push(part["text"]);
      } else {
        textChunks.push(part["text"]);
      }
    }
    const fc = asObject(part["functionCall"]);
    if (fc && typeof fc["name"] === "string") {
      toolCalls.push({
        id: `call_gemini_${toolCalls.length}`,
        type: "function",
        function: {
          name: fc["name"],
          arguments: JSON.stringify(fc["args"] ?? {}),
        },
      });
    }
  }

  const message: JsonObject = {
    role: "assistant",
    content: textChunks.length > 0 ? textChunks.join("") : null,
  };
  if (thoughtChunks.length > 0) {
    message["reasoning_content"] = thoughtChunks.join("");
  }
  if (toolCalls.length > 0) {
    message["tool_calls"] = toolCalls;
  }

  const usage = parseGeminiUsage(obj);
  const model = typeof obj["modelVersion"] === "string" ? obj["modelVersion"] : "";
  const id = typeof obj["responseId"] === "string" ? obj["responseId"] : `chatcmpl-gemini-${Date.now()}`;

  return {
    id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message,
        finish_reason: mapFinishReason(first?.["finishReason"], toolCalls.length > 0),
      },
    ],
    ...(usage !== null ? { usage: toOpenAiUsageObject(usage) } : {}),
  };
}

/** Gemini SSE → OpenAI SSE 帧级转换器（单次解析，供 SsePipe 与结算管线共享）。 */
function createStreamToOpenAI(): SseFrameTransform {
  const encoder = new TextEncoder();
  const created = Math.floor(Date.now() / 1000);
  let id = `chatcmpl-gemini-${Date.now()}`;
  let model = "";
  let sentRole = false;
  let toolCallIndex = 0;
  let hasToolCalls = false;
  let lastFinishReason: unknown = undefined;
  let lastUsage: TokenUsage | null = null;
  let doneSent = false;

  const enqueue = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    chunk: JsonObject,
  ) => {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
  };

  const baseChunk = (choices: JsonObject[], extra?: JsonObject): JsonObject => ({
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices,
    ...(extra ?? {}),
  });

  function consume(
    event: SseEvent,
    controller: ReadableStreamDefaultController<Uint8Array>,
  ): boolean {
    const obj = asObject(event.data);
    if (!obj) {
      return true;
    }
    if (typeof obj["responseId"] === "string" && obj["responseId"].length > 0) {
      id = obj["responseId"];
    }
    if (typeof obj["modelVersion"] === "string" && obj["modelVersion"].length > 0) {
      model = obj["modelVersion"];
    }

    const usage = parseGeminiUsage(obj);
    if (usage !== null) {
      lastUsage = usage;
    }

    const err = asObject(obj["error"]);
    if (err) {
      const message =
        typeof err["message"] === "string" ? err["message"] : "Upstream Gemini stream error";
      enqueue(controller, { error: { message } });
      doneSent = true;
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      return false;
    }

    const candidates = Array.isArray(obj["candidates"]) ? obj["candidates"] : [];
    const first = asObject(candidates[0]);
    if (!first) {
      return true;
    }

    const content = asObject(first["content"]);
    const parts = Array.isArray(content?.["parts"]) ? content["parts"] : [];

    for (const rawPart of parts) {
      const part = asObject(rawPart);
      if (!part) {
        continue;
      }
      if (typeof part["text"] === "string" && part["text"].length > 0) {
        const delta: JsonObject = sentRole ? {} : { role: "assistant" };
        sentRole = true;
        if (part["thought"] === true) {
          delta["reasoning_content"] = part["text"];
        } else {
          delta["content"] = part["text"];
        }
        enqueue(controller, baseChunk([{ index: 0, delta, finish_reason: null }]));
      }
      const fc = asObject(part["functionCall"]);
      if (fc && typeof fc["name"] === "string") {
        const idx = toolCallIndex++;
        hasToolCalls = true;
        const delta: JsonObject = sentRole ? {} : { role: "assistant" };
        sentRole = true;
        delta["tool_calls"] = [
          {
            index: idx,
            id: `call_gemini_${idx}`,
            type: "function",
            function: {
              name: fc["name"],
              arguments: JSON.stringify(fc["args"] ?? {}),
            },
          },
        ];
        enqueue(controller, baseChunk([{ index: 0, delta, finish_reason: null }]));
      }
    }

    if (first["finishReason"] !== undefined && first["finishReason"] !== null) {
      lastFinishReason = first["finishReason"];
    }

    return true;
  }

  return {
    consume,
    onEnd(controller) {
      if (doneSent) {
        return;
      }
      if (lastFinishReason !== undefined || sentRole) {
        enqueue(
          controller,
          baseChunk([
            {
              index: 0,
              delta: {},
              finish_reason: mapFinishReason(lastFinishReason, hasToolCalls),
            },
          ]),
        );
      }
      if (lastUsage !== null) {
        enqueue(controller, baseChunk([], { usage: toOpenAiUsageObject(lastUsage) }));
      }
      doneSent = true;
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
    },
  };
}

function transformStreamToOpenAI(
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  return pipeSseStream(body, { transform: createStreamToOpenAI() });
}

export const geminiAdapter: ProviderAdapter = {
  type: "gemini",
  supports(kind: EndpointKind): boolean {
    return kind === "chat" || kind === "embeddings";
  },
  buildRequest,
  transformResponse,
  parseUsage: parseGeminiUsage,
  parseStreamUsage: parseOpenAiUsage,
  transformStreamToOpenAI,
  createStreamToOpenAI,
};
