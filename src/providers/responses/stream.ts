// OpenAI Responses API 流式出站转换（上游 OpenAI chat SSE → Responses SSE）。
import {
  pipeSseStream,
  type SseEvent,
  type SseFrameTransform,
} from "../sse-pipe";
import {
  mapToIncompleteDetails,
  mapToResponsesStatus,
  toResponsesUsage,
} from "./outbound";
import {
  newFunctionCallId,
  newMessageItemId,
  newReasoningItemId,
  newResponseId,
  type JsonObject,
} from "./shared";

// ============ 流式出站转换（上游 OpenAI chat SSE → Responses SSE） ============

interface MessageItemState {
  id: string;
  outputIndex: number;
  contentIndex: number;
  text: string;
}

interface ToolItemState {
  id: string;
  outputIndex: number;
  callId: string;
  name: string;
  arguments: string;
}

interface ReasoningItemState {
  id: string;
  outputIndex: number;
  text: string;
}

/**
 * 上游 OpenAI chat.completion.chunk SSE 事件 → Responses SSE 帧转换（OR §1.3/§2.2 /
 * design §3.4 状态机；R2.4 统一 SsePipe 帧层，消除转换器自有 decode/parse）。
 * 事件序列：response.created → response.in_progress → output_item.added → content_part.added →
 * output_text.delta×N →（finish）output_text.done → content_part.done → output_item.done →
 * response.completed（usage 换算并入）→ 流终止（无 [DONE]、无 event: 行，纯 data: JSON 帧）。
 * 工具流：output_item.added（function_call）→ function_call_arguments.delta×N →
 * function_call_arguments.done → output_item.done。
 * D8：所有事件携带 sequence_number（单调递增）；item_id/output_index/content_index 齐全；
 * message item 恒含 content 数组；status 显式（completed/incomplete/failed）。
 * 异常兜底（OR §4 风险 3）：流在未收到 finish_reason 时结束 → 尽力合成 response.failed；
 * 上游 error data 块 → error 事件（SDK 收到即抛，流终止）。
 * 每次调用创建独立状态机；consume 返回 false 后 pump 继续排空上游（结算由 pump 拥有，
 * 响应不早于结算关闭——旧实现用注释规避的 settle 竞态由此从构造上消除）。
 * includeReasoning（R4）：true 时上游 delta.reasoning_content → reasoning 输出项事件序列
 * （output_item.added → reasoning_summary_text.delta×N → done → output_item.done）；
 * false（缺省）→ 零回归，reasoning_content 不产生任何事件。
 */
export function createStreamToResponsesTransform(
  includeReasoning = false,
): SseFrameTransform {
  const encoder = new TextEncoder();
  const responseId = newResponseId();
  const createdAt = Math.floor(Date.now() / 1000);
  let model = "";
  let sequenceNumber = 0;
  let started = false;
  let terminated = false;
  let finishReason: string | null = null;
  let usageData: JsonObject | null = null;
  let messageItem: MessageItemState | null = null;
  const toolItems = new Map<number, ToolItemState>();
  let reasoningItem: ReasoningItemState | null = null;
  let nextOutputIndex = 0;
  const output: JsonObject[] = [];
  let itemsClosed = false;

  function enqueue(
    controller: ReadableStreamDefaultController<Uint8Array>,
    type: string,
    payload: JsonObject,
  ): void {
    controller.enqueue(
      encoder.encode(
        `data: ${JSON.stringify({ type, sequence_number: sequenceNumber++, ...payload })}\n\n`,
      ),
    );
  }

  /** response 快照（D8：status 显式；in_progress 阶段 output 为空数组，终态带完整 output）。 */
  function responseSnapshot(status: string): JsonObject {
    return {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status,
      model,
      output: status === "in_progress" ? [] : [...output],
    };
  }

  function sendStart(controller: ReadableStreamDefaultController<Uint8Array>): void {
    if (started) {
      return;
    }
    started = true;
    enqueue(controller, "response.created", { response: responseSnapshot("in_progress") });
    enqueue(controller, "response.in_progress", { response: responseSnapshot("in_progress") });
  }

  /** 关闭所有未完成 item（幂等）：done 系列事件 + 累积终态 output。 */
  function closeItems(controller: ReadableStreamDefaultController<Uint8Array>): void {
    if (itemsClosed) {
      return;
    }
    itemsClosed = true;
    // R4：reasoning item 最先关闭（outputIndex 最先分配——上游 reasoning 先于 content）
    if (reasoningItem !== null) {
      const { id, outputIndex, text } = reasoningItem;
      enqueue(controller, "response.reasoning_summary_text.done", {
        item_id: id,
        output_index: outputIndex,
        text,
      });
      const reasoningDone: JsonObject = {
        type: "reasoning",
        id,
        summary: text.length > 0 ? [{ type: "summary_text", text }] : [],
        status: "completed",
      };
      enqueue(controller, "response.output_item.done", {
        item: reasoningDone,
        output_index: outputIndex,
      });
      output.push(reasoningDone);
    }
    if (messageItem !== null) {
      const { id, outputIndex, contentIndex, text } = messageItem;
      enqueue(controller, "response.output_text.done", {
        item_id: id,
        output_index: outputIndex,
        content_index: contentIndex,
        text,
      });
      enqueue(controller, "response.content_part.done", {
        item_id: id,
        output_index: outputIndex,
        content_index: contentIndex,
        part: { type: "output_text", text, annotations: [] },
      });
      // item 级 status 与 response 级同步（OR §1.2）：finish_reason length/content_filter →
      // response incomplete，message item 亦为 incomplete；null（无 finish）按 completed（内容已完整输出）
      const itemStatus =
        mapToResponsesStatus(finishReason) === "completed" ? "completed" : "incomplete";
      const doneItem: JsonObject = {
        type: "message",
        id,
        status: itemStatus,
        role: "assistant",
        content:
          text.length > 0
            ? [{ type: "output_text", text, annotations: [] }]
            : [],
      };
      enqueue(controller, "response.output_item.done", {
        item: doneItem,
        output_index: outputIndex,
      });
      output.push(doneItem);
    }
    for (const tool of toolItems.values()) {
      enqueue(controller, "response.function_call_arguments.done", {
        item_id: tool.id,
        output_index: tool.outputIndex,
        name: tool.name,
        arguments: tool.arguments,
      });
      const doneItem: JsonObject = {
        type: "function_call",
        id: tool.id,
        call_id: tool.callId,
        name: tool.name,
        arguments: tool.arguments,
        status: "completed",
      };
      enqueue(controller, "response.output_item.done", {
        item: doneItem,
        output_index: tool.outputIndex,
      });
      output.push(doneItem);
    }
  }

  /** 终态事件（completed / incomplete）：usage 换算并入；流终止（无 [DONE]，D3）。 */
  function sendTerminal(controller: ReadableStreamDefaultController<Uint8Array>): void {
    if (terminated) {
      return;
    }
    terminated = true;
    const status = mapToResponsesStatus(finishReason);
    const snapshot = responseSnapshot(status);
    if (usageData !== null) {
      snapshot["usage"] = usageData;
    }
    if (status === "completed") {
      snapshot["completed_at"] = Math.floor(Date.now() / 1000);
      enqueue(controller, "response.completed", { response: snapshot });
    } else {
      snapshot["incomplete_details"] = mapToIncompleteDetails(finishReason);
      enqueue(controller, "response.incomplete", { response: snapshot });
    }
  }

  /** 上游异常中段兜底：尽力合成 response.failed（SDK 对缺终态事件的流报错，OR §4 风险 3）。 */
  function sendFailed(
    controller: ReadableStreamDefaultController<Uint8Array>,
    message: string,
  ): void {
    if (terminated) {
      return;
    }
    terminated = true;
    const snapshot = responseSnapshot("failed");
    snapshot["error"] = { code: "server_error", message };
    enqueue(controller, "response.failed", { response: snapshot });
  }

  function sendErrorEvent(
    controller: ReadableStreamDefaultController<Uint8Array>,
    message: unknown,
  ): void {
    if (terminated) {
      return;
    }
    terminated = true;
    enqueue(controller, "error", {
      code: null,
      message: typeof message === "string" ? message : "Upstream stream error",
      param: null,
    });
  }

  function pushText(
    controller: ReadableStreamDefaultController<Uint8Array>,
    text: string,
  ): void {
    if (messageItem === null) {
      messageItem = {
        id: newMessageItemId(),
        outputIndex: nextOutputIndex++,
        contentIndex: 0,
        text: "",
      };
      enqueue(controller, "response.output_item.added", {
        item: {
          type: "message",
          id: messageItem.id,
          status: "in_progress",
          role: "assistant",
          content: [],
        },
        output_index: messageItem.outputIndex,
      });
      enqueue(controller, "response.content_part.added", {
        item_id: messageItem.id,
        output_index: messageItem.outputIndex,
        content_index: messageItem.contentIndex,
        part: { type: "output_text", text: "", annotations: [] },
      });
    }
    messageItem.text += text;
    enqueue(controller, "response.output_text.delta", {
      item_id: messageItem.id,
      output_index: messageItem.outputIndex,
      content_index: messageItem.contentIndex,
      delta: text,
    });
  }

  /** R4：reasoning_content 段 → reasoning 输出项事件（首次建项 + added，逐段 delta）。 */
  function pushReasoning(
    controller: ReadableStreamDefaultController<Uint8Array>,
    text: string,
  ): void {
    if (reasoningItem === null) {
      reasoningItem = {
        id: newReasoningItemId(),
        outputIndex: nextOutputIndex++,
        text: "",
      };
      enqueue(controller, "response.output_item.added", {
        item: {
          type: "reasoning",
          id: reasoningItem.id,
          summary: [],
          status: "in_progress",
        },
        output_index: reasoningItem.outputIndex,
      });
    }
    reasoningItem.text += text;
    enqueue(controller, "response.reasoning_summary_text.delta", {
      item_id: reasoningItem.id,
      output_index: reasoningItem.outputIndex,
      delta: text,
    });
  }

  function pushToolCall(
    controller: ReadableStreamDefaultController<Uint8Array>,
    rawCall: JsonObject,
  ): void {
    const toolIndex = typeof rawCall["index"] === "number" ? rawCall["index"] : 0;
    const fn = rawCall["function"];
    const fnObj = fn && typeof fn === "object" ? (fn as JsonObject) : null;
    const fnName = fnObj !== null && typeof fnObj["name"] === "string" ? fnObj["name"] : "";
    const fnArgs = fnObj !== null ? fnObj["arguments"] : undefined;
    // 空/缺失 id → 合成（design §1.3）；同一 tool index 的后续 delta 复用首次结果。
    const rawCallId = typeof rawCall["id"] === "string" ? rawCall["id"] : "";
    const callId = rawCallId.length > 0 ? rawCallId : newFunctionCallId();

    let tool = toolItems.get(toolIndex);
    if (tool === undefined) {
      tool = {
        id: newFunctionCallId(),
        outputIndex: nextOutputIndex++,
        callId,
        name: fnName.length > 0 ? fnName : `tool_${toolIndex}`,
        arguments: "",
      };
      toolItems.set(toolIndex, tool);
      enqueue(controller, "response.output_item.added", {
        item: {
          type: "function_call",
          id: tool.id,
          call_id: tool.callId,
          name: tool.name,
          arguments: "",
          status: "in_progress",
        },
        output_index: tool.outputIndex,
      });
    }
    if (typeof fnArgs === "string" && fnArgs.length > 0) {
      tool.arguments += fnArgs;
      enqueue(controller, "response.function_call_arguments.delta", {
        item_id: tool.id,
        output_index: tool.outputIndex,
        delta: fnArgs,
      });
    }
  }

  function handleEvent(
    event: SseEvent,
    controller: ReadableStreamDefaultController<Uint8Array>,
  ): void {
    const data = event.data;
    if (data === null) {
      // [DONE] / 空事件：上游已终止 → 关闭 item 并发送终态（无 [DONE] 输出，D3）
      closeItems(controller);
      sendTerminal(controller);
      return;
    }
    if (typeof data !== "object" || Array.isArray(data)) {
      return; // ping / 未知事件 / 非 JSON 帧（容错跳过，不打断流）
    }
    const obj = data as JsonObject;
    // 模型名取自首 chunk（上游模型名；response 快照使用）
    const chunkModel = obj["model"];
    if (typeof chunkModel === "string" && chunkModel.length > 0 && model.length === 0) {
      model = chunkModel;
    }
    // 流内错误通知（OpenAI 形态 {error:{message}}）
    const err = obj["error"];
    if (err && typeof err === "object") {
      sendErrorEvent(controller, (err as JsonObject)["message"]);
      return;
    }
    // usage 尾包（choices 空数组或并入 finish chunk）：记录换算结果；finish 后立即终态
    const usage = obj["usage"];
    if (usage && typeof usage === "object") {
      const converted = toResponsesUsage(usage as JsonObject);
      if (converted !== null) {
        usageData = converted;
      }
      if (finishReason !== null) {
        sendTerminal(controller);
      }
    }

    const choices = obj["choices"];
    if (!Array.isArray(choices) || choices.length === 0) {
      return; // usage 尾包已处理
    }
    const choice = choices[0];
    if (!choice || typeof choice !== "object") {
      return;
    }
    if (finishReason !== null) {
      return; // finish 之后的 chunk（不应出现）防御性忽略
    }
    sendStart(controller);

    const delta = (choice as JsonObject)["delta"];
    if (delta && typeof delta === "object") {
      const d = delta as JsonObject;
      const content = d["content"];
      if (typeof content === "string" && content.length > 0) {
        pushText(controller, content);
      }
      // R4：上游 delta.reasoning_content → reasoning 事件（仅 include 请求）
      const reasoning = d["reasoning_content"];
      if (includeReasoning && typeof reasoning === "string" && reasoning.length > 0) {
        pushReasoning(controller, reasoning);
      }
      const toolCallsRaw = d["tool_calls"];
      if (Array.isArray(toolCallsRaw)) {
        for (const rawCall of toolCallsRaw) {
          if (!rawCall || typeof rawCall !== "object") {
            continue;
          }
          pushToolCall(controller, rawCall as JsonObject);
        }
      }
    }

    const chunkFinish = (choice as JsonObject)["finish_reason"];
    if (typeof chunkFinish === "string") {
      finishReason = chunkFinish;
      closeItems(controller);
      // 终态延后：usage 尾包（下一 chunk）携带精确 usage；无尾包时 [DONE]/流结束兜底
    }
  }

  return {
    consume(event, controller) {
      handleEvent(event, controller);
      // 终态后 pump 继续排空上游（不投喂）；结算由 pump 拥有，响应不早于结算关闭
      return !terminated;
    },
    onError(error, controller) {
      const message = error instanceof Error ? error.message : "Upstream stream error";
      sendErrorEvent(controller, message); // 输出 error 事件后由 pipe 正常关闭（旧语义）
    },
    onEnd(controller) {
      // 上游流结束（无论是否收到 [DONE]）：若尚未终态，尽力合成（OR §4 风险 3）
      if (!terminated) {
        closeItems(controller);
        if (finishReason !== null) {
          sendTerminal(controller);
        } else {
          sendFailed(controller, "Upstream stream ended without a finish_reason");
        }
      }
    },
  };
}

/**
 * 上游 OpenAI chat SSE 字节流 → Responses SSE（字节级包装，供 corner 路径
 * （anthropic 上游）使用；主路径由代理管线直接消费 createStreamToResponsesTransform 的帧）。
 */
export function transformStreamToResponses(
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  return pipeSseStream(body, { transform: createStreamToResponsesTransform() });
}

