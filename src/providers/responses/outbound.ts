// OpenAI Responses API 非流式出站转换（内部 chat 响应 → Responses response）。
import {
  newFunctionCallId,
  newMessageItemId,
  newReasoningItemId,
  newResponseId,
  type JsonObject,
} from "./shared";

// ============ 非流式出站转换（内部 chat 响应 → Responses response） ============

/** OpenAI finish_reason → Responses status（OR §2.2 映射表；refusal → completed + refusal 块）。 */
export function mapToResponsesStatus(finishReason: unknown): "completed" | "incomplete" {
  switch (finishReason) {
    case "length":
    case "content_filter":
      return "incomplete";
    default:
      return "completed"; // stop / tool_calls / refusal / null
  }
}

export function mapToIncompleteDetails(finishReason: unknown): JsonObject {
  return finishReason === "length"
    ? { reason: "max_output_tokens" }
    : { reason: "content_filter" };
}

/**
 * OpenAI 形态 usage → Responses 形态（OR §1.2 对照）：
 * input_tokens ← prompt_tokens；output_tokens ← completion_tokens（已含 reasoning，不重复加）；
 * details 按上游实际值透传（cached_tokens / cache_write_tokens / reasoning_tokens）。
 * 缺 prompt/completion → null（免计路径，不伪造 usage）。
 */
export function toResponsesUsage(usage: JsonObject): JsonObject | null {
  const prompt = usage["prompt_tokens"];
  const completion = usage["completion_tokens"];
  if (typeof prompt !== "number" || typeof completion !== "number") {
    return null;
  }
  const total = usage["total_tokens"];
  const result: JsonObject = {
    input_tokens: prompt,
    output_tokens: completion,
    total_tokens: typeof total === "number" ? total : prompt + completion,
  };
  const promptDetails = usage["prompt_tokens_details"];
  if (promptDetails && typeof promptDetails === "object") {
    const d = promptDetails as JsonObject;
    const inputDetails: JsonObject = {};
    if (typeof d["cached_tokens"] === "number") {
      inputDetails["cached_tokens"] = d["cached_tokens"];
    }
    if (typeof d["cache_write_tokens"] === "number") {
      inputDetails["cache_write_tokens"] = d["cache_write_tokens"];
    }
    if (Object.keys(inputDetails).length > 0) {
      result["input_tokens_details"] = inputDetails;
    }
  }
  const completionDetails = usage["completion_tokens_details"];
  if (completionDetails && typeof completionDetails === "object") {
    const d = completionDetails as JsonObject;
    if (typeof d["reasoning_tokens"] === "number") {
      result["output_tokens_details"] = { reasoning_tokens: d["reasoning_tokens"] };
    }
  }
  return result;
}

/**
 * 内部/上游 OpenAI chat.completion 响应 → Responses response（OR §2.2 / design §3.3）。
 * 仅取首 choice；model 优先用入站内部模型名（D2；路由层从原始 body 提取后传入，缺失时回退上游 model）。
 * includeReasoning（R4）：入站 include 命中白名单时，上游 message.reasoning_content →
 * reasoning item（放 message 之前——上游 reasoning 先于 content 生成，贴近真实顺序）。
 */
export function transformResponseToResponses(
  data: unknown,
  model = "",
  includeReasoning = false,
): unknown {
  if (!data || typeof data !== "object") {
    return data;
  }
  const response = data as JsonObject;
  const choices = response["choices"];
  const choice =
    Array.isArray(choices) && choices.length > 0 && typeof choices[0] === "object"
      ? (choices[0] as JsonObject)
      : null;
  const message = choice?.["message"];
  const m = message && typeof message === "object" ? (message as JsonObject) : null;
  const finishReason = choice?.["finish_reason"];
  const status = mapToResponsesStatus(finishReason);

  const output: JsonObject[] = [];
  // R4：reasoning item（仅 include 请求 + 上游带 reasoning_content；summary_text 取原文，
  // raw 与 summary_text 同内容——网关上游无 summary/raw 区分，取同一文本）
  const reasoningText = m?.["reasoning_content"];
  if (
    includeReasoning &&
    typeof reasoningText === "string" &&
    reasoningText.length > 0
  ) {
    output.push({
      type: "reasoning",
      id: newReasoningItemId(),
      summary: [{ type: "summary_text", text: reasoningText }],
      status: "completed",
    });
  }

  // message item（恒定存在，content 数组恒定非空语义 —— D8：SDK 断言 content 数组结构）
  const content: JsonObject[] = [];
  const text = m?.["content"];
  if (typeof text === "string" && text.length > 0) {
    content.push({ type: "output_text", text, annotations: [] });
  }
  const refusal = m?.["refusal"];
  if (typeof refusal === "string" && refusal.length > 0) {
    content.push({ type: "refusal", refusal });
  }
  // item 级 status 与 response 级同步（OR §1.2：message item 可为 completed/incomplete）：
  // 截断（length/content_filter）→ incomplete，其余 → completed
  const itemStatus = status === "completed" ? "completed" : "incomplete";
  output.push({
    type: "message",
    id: newMessageItemId(),
    status: itemStatus,
    role: "assistant",
    content,
  });

  // tool_calls → function_call items（每条 tool_call 一个 item；id/call_id 同源，OR §1.2 两字段都收）
  const toolCalls = m?.["tool_calls"];
  if (Array.isArray(toolCalls)) {
    for (const rawCall of toolCalls) {
      if (!rawCall || typeof rawCall !== "object") {
        continue;
      }
      const call = rawCall as JsonObject;
      const fn = call["function"];
      if (!fn || typeof fn !== "object") {
        continue;
      }
      const f = fn as JsonObject;
      if (typeof f["name"] !== "string") {
        continue;
      }
      // 空/缺失 id → 合成（design §1.3）：避免 Codex 自行合成 name:counter 造成跨轮错配
      const rawCallId = typeof call["id"] === "string" ? call["id"] : "";
      const callId = rawCallId.length > 0 ? rawCallId : newFunctionCallId();
      const args = f["arguments"];
      output.push({
        type: "function_call",
        id: callId,
        call_id: callId,
        name: f["name"],
        arguments: typeof args === "string" ? args : JSON.stringify(args ?? {}),
        status: "completed",
      });
    }
  }

  const outputText = content
    .filter((block) => block["type"] === "output_text")
    .map((block) => String(block["text"] ?? ""))
    .join("");

  const result: JsonObject = {
    id: newResponseId(),
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status,
    model:
      model.length > 0
        ? model
        : typeof response["model"] === "string"
          ? response["model"]
          : "",
    output,
    output_text: outputText,
  };
  if (status === "completed") {
    result["completed_at"] = Math.floor(Date.now() / 1000);
  } else {
    result["incomplete_details"] = mapToIncompleteDetails(finishReason);
  }
  const usage = response["usage"];
  if (usage && typeof usage === "object") {
    const converted = toResponsesUsage(usage as JsonObject);
    if (converted !== null) {
      result["usage"] = converted;
    }
  }
  return result;
}

