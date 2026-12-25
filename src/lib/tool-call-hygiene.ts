// 工具调用配对卫生（分支 1：OpenAI Chat 入站；design §1.2/§1.3b 的共享纯函数）。
// 修复被中断 agent 循环留下的孤儿 tool_calls / tool 消息：
// - 空 call_id 确定性重命名（call_<n>，避开已用 id；空 output 按出现顺序 FIFO 绑定）；
// - 孤儿 tool 消息（无对应 assistant tool_call）→ 丢弃 + 告警；
// - 孤儿 tool_call（无对应 tool 消息）→ 紧随 assistant 的连续 tool 消息块之后注入合成响应；
// - 同一 tool_call_id 的重复 tool 消息 → 首个保留，其余按孤儿丢弃。
// 全部配对完整时数组顺序与对象引用不变（零回归）。
// 另含 Responses 面 verbatim 路径的 input items 版本（sanitizeResponsesInput）——
// verbatim 不经过 buildInternalFromResponses，必须在原始 input 上执行同一套配对修复。
import type { Logger } from "./logger";
import { logger as moduleLogger } from "./logger";

type JsonObject = Record<string, unknown>;

/** 孤儿 tool_call 的合成 tool 响应文案（cc-switch #7504 上游已验证可接受；恒短）。 */
const SYNTHETIC_TOOL_RESULT = "[tool result unavailable: call interrupted]";

export function sanitizeToolCallPairs(
  messages: JsonObject[],
  logger: Logger = moduleLogger,
): void {
  normalizeEmptyToolCallIds(messages);

  // 期望集合 E：assistant tool_calls[].id（全局配对，不依赖顺序）
  const expected = new Set<string>();
  for (const message of messages) {
    if (message["role"] !== "assistant") continue;
    const toolCalls = message["tool_calls"];
    if (!Array.isArray(toolCalls)) continue;
    for (const rawCall of toolCalls) {
      if (!rawCall || typeof rawCall !== "object") continue;
      const callId = (rawCall as JsonObject)["id"];
      if (typeof callId === "string" && callId.length > 0) {
        expected.add(callId);
      }
    }
  }

  // 第一遍：保留配对的 tool 消息（重复 id 只留首个）；孤儿 output 丢弃
  const keptToolIds = new Set<string>();
  const kept: JsonObject[] = [];
  for (const message of messages) {
    if (message["role"] !== "tool") {
      kept.push(message);
      continue;
    }
    const toolCallId = message["tool_call_id"];
    if (
      typeof toolCallId !== "string" ||
      toolCallId.length === 0 ||
      !expected.has(toolCallId) ||
      keptToolIds.has(toolCallId)
    ) {
      logger.warn("orphan_tool_message_dropped", {
        tool_call_id: typeof toolCallId === "string" ? toolCallId : "",
      });
      continue;
    }
    keptToolIds.add(toolCallId);
    kept.push(message);
  }

  // 第二遍：缺失的 tool_call 在该 assistant 的连续 tool 消息块之后注入合成响应
  const syntheticByIndex = new Map<number, JsonObject[]>();
  const synthesized = new Set<string>();
  for (let i = 0; i < kept.length; i++) {
    const message = kept[i];
    if (message === undefined || message["role"] !== "assistant") continue;
    const toolCalls = message["tool_calls"];
    if (!Array.isArray(toolCalls)) continue;
    let insertAt = i + 1;
    while (insertAt < kept.length && kept[insertAt]?.["role"] === "tool") {
      insertAt += 1;
    }
    for (const rawCall of toolCalls) {
      if (!rawCall || typeof rawCall !== "object") continue;
      const callId = (rawCall as JsonObject)["id"];
      if (typeof callId !== "string" || callId.length === 0) continue;
      if (keptToolIds.has(callId) || synthesized.has(callId)) continue;
      synthesized.add(callId);
      const additions = syntheticByIndex.get(insertAt) ?? [];
      additions.push({
        role: "tool",
        tool_call_id: callId,
        content: SYNTHETIC_TOOL_RESULT,
      });
      syntheticByIndex.set(insertAt, additions);
      logger.warn("orphan_tool_call_synthesized", { tool_call_id: callId });
    }
  }

  const sanitized: JsonObject[] = [];
  for (let i = 0; i <= kept.length; i++) {
    const additions = syntheticByIndex.get(i);
    if (additions !== undefined) {
      sanitized.push(...additions);
    }
    const message = kept[i];
    if (message !== undefined) {
      sanitized.push(message);
    }
  }
  messages.splice(0, messages.length, ...sanitized);
}

/**
 * 入站空 call_id 确定性重命名（design §1.3b）：空 call 按出现顺序取 call_<n>（避开已用 id），
 * 空 output 按出现顺序 FIFO 绑定到空 call；多并行空 call 场景属 best-effort
 * （该场景现网关下本已不可用，出站合成修复阻断新空 id 产生）。
 */
function normalizeEmptyToolCallIds(messages: JsonObject[]): void {
  const used = new Set<string>();
  for (const message of messages) {
    if (message["role"] === "tool") {
      const id = message["tool_call_id"];
      if (typeof id === "string" && id.length > 0) {
        used.add(id);
      }
      continue;
    }
    if (message["role"] !== "assistant") continue;
    const toolCalls = message["tool_calls"];
    if (!Array.isArray(toolCalls)) continue;
    for (const rawCall of toolCalls) {
      if (!rawCall || typeof rawCall !== "object") continue;
      const callId = (rawCall as JsonObject)["id"];
      if (typeof callId === "string" && callId.length > 0) {
        used.add(callId);
      }
    }
  }

  let counter = 0;
  const nextId = (): string => {
    let id: string;
    do {
      counter += 1;
      id = `call_${counter}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };

  const emptyCallIds: string[] = [];
  for (const message of messages) {
    if (message["role"] !== "assistant") continue;
    const toolCalls = message["tool_calls"];
    if (!Array.isArray(toolCalls)) continue;
    for (const rawCall of toolCalls) {
      if (!rawCall || typeof rawCall !== "object") continue;
      const call = rawCall as JsonObject;
      const callId = call["id"];
      if (typeof callId === "string" && callId.length > 0) continue;
      const assigned = nextId();
      call["id"] = assigned;
      emptyCallIds.push(assigned);
    }
  }

  let fifo = 0;
  for (const message of messages) {
    if (message["role"] !== "tool") continue;
    const callId = message["tool_call_id"];
    if (typeof callId === "string" && callId.length > 0) continue;
    message["tool_call_id"] =
      fifo < emptyCallIds.length ? emptyCallIds[fifo] : nextId();
    fifo += 1;
  }
}

/**
 * Responses 面 verbatim 路径需要维护配对卫生的 (callType, outputType) 组（P1-2 泛化）：
 * 覆盖标准 function_call 及 Codex/Responses API 扩展工具配对。
 */
const RESPONSES_CALL_OUTPUT_PAIRS: ReadonlyArray<
  readonly [callType: string, outputType: string]
> = [
  ["function_call", "function_call_output"],
  ["custom_tool_call", "custom_tool_call_output"],
  ["shell_call", "shell_call_output"],
  ["local_shell_call", "local_shell_call_output"],
  ["apply_patch_call", "apply_patch_call_output"],
];

const CALL_TO_OUTPUT_TYPE = new Map<string, string>(RESPONSES_CALL_OUTPUT_PAIRS);
const OUTPUT_TO_CALL_TYPE = new Map<string, string>(
  RESPONSES_CALL_OUTPUT_PAIRS.map(([callType, outputType]) => [outputType, callType]),
);

/**
 * Responses 面 verbatim 路径的 input items 配对卫生（design §1.2 的 Responses 形态）。
 * verbatimRequest 开集透传 rawBody，不经过 buildInternalFromResponses；此函数在发送前
 * 对原始 input items 做同一套修复（按 (callType, outputType) 组各自配对，不依赖顺序）：
 * - 空 call_id 确定性重命名（call_<n>，全局避开已用 id；空 output 在同组内 FIFO 绑定）；
 * - 孤儿 *_output → 丢弃 + 告警；
 * - 孤儿 *_call → 紧随其后注入对应合成 *_output + 告警；
 * - 同组重复 output call_id → 首个保留。
 * 全部配对完整时数组顺序与对象内容不变（零回归）。
 */
export function sanitizeResponsesInput(
  input: unknown[],
  logger: Logger = moduleLogger,
): unknown[] {
  const items = input.map((item) =>
    item && typeof item === "object" ? { ...(item as JsonObject) } : item,
  );

  // 空 call_id：先收集全部配对类型的已用 id，再按组内出现顺序分配 call_<n>
  const used = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as JsonObject;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    if (!CALL_TO_OUTPUT_TYPE.has(type) && !OUTPUT_TO_CALL_TYPE.has(type)) {
      continue;
    }
    const callId = record["call_id"];
    if (typeof callId === "string" && callId.length > 0) {
      used.add(callId);
    }
  }
  let counter = 0;
  const nextId = (): string => {
    let id: string;
    do {
      counter += 1;
      id = `call_${counter}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };

  // 按 callType 分组记录空 call_id，确保空 output 只与同组空 call FIFO 绑定
  const emptyCallIdsByType = new Map<string, string[]>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as JsonObject;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    if (!CALL_TO_OUTPUT_TYPE.has(type)) continue;
    const callId = record["call_id"];
    if (typeof callId === "string" && callId.length > 0) continue;
    const assigned = nextId();
    record["call_id"] = assigned;
    const list = emptyCallIdsByType.get(type) ?? [];
    list.push(assigned);
    emptyCallIdsByType.set(type, list);
  }
  const fifoIndexByType = new Map<string, number>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as JsonObject;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    const callType = OUTPUT_TO_CALL_TYPE.get(type);
    if (callType === undefined) continue;
    const callId = record["call_id"];
    if (typeof callId === "string" && callId.length > 0) continue;
    const list = emptyCallIdsByType.get(callType) ?? [];
    const fifo = fifoIndexByType.get(callType) ?? 0;
    record["call_id"] = fifo < list.length ? list[fifo] : nextId();
    fifoIndexByType.set(callType, fifo + 1);
  }

  // 期望集合 E（按 callType 分组）：callType -> Set<call_id>
  const expectedByCallType = new Map<string, Set<string>>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as JsonObject;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    if (!CALL_TO_OUTPUT_TYPE.has(type)) continue;
    const callId = record["call_id"];
    if (typeof callId === "string" && callId.length > 0) {
      let set = expectedByCallType.get(type);
      if (set === undefined) {
        set = new Set<string>();
        expectedByCallType.set(type, set);
      }
      set.add(callId);
    }
  }

  // 保留配对 output（同组重复 id 只留首个）；孤儿 output 丢弃
  const keptOutputIdsByCallType = new Map<string, Set<string>>();
  const kept: unknown[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") {
      kept.push(item);
      continue;
    }
    const record = item as JsonObject;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    const callType = OUTPUT_TO_CALL_TYPE.get(type);
    if (callType === undefined) {
      kept.push(item);
      continue;
    }
    const callId = record["call_id"];
    const expected = expectedByCallType.get(callType);
    let keptSet = keptOutputIdsByCallType.get(callType);
    if (keptSet === undefined) {
      keptSet = new Set<string>();
      keptOutputIdsByCallType.set(callType, keptSet);
    }
    if (
      typeof callId !== "string" ||
      callId.length === 0 ||
      expected === undefined ||
      !expected.has(callId) ||
      keptSet.has(callId)
    ) {
      logger.warn("orphan_responses_output_dropped", {
        type,
        call_id: typeof callId === "string" ? callId : "",
      });
      continue;
    }
    keptSet.add(callId);
    kept.push(item);
  }

  // 缺失 output 的 *_call → 紧随其后注入对应合成 *_output
  const result: unknown[] = [];
  const synthesizedByCallType = new Map<string, Set<string>>();
  for (const item of kept) {
    result.push(item);
    if (!item || typeof item !== "object") continue;
    const record = item as JsonObject;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    const outputType = CALL_TO_OUTPUT_TYPE.get(type);
    if (outputType === undefined) continue;
    const callId = record["call_id"];
    if (typeof callId !== "string" || callId.length === 0) continue;
    const keptSet = keptOutputIdsByCallType.get(type);
    let synthSet = synthesizedByCallType.get(type);
    if (synthSet === undefined) {
      synthSet = new Set<string>();
      synthesizedByCallType.set(type, synthSet);
    }
    if (keptSet?.has(callId) || synthSet.has(callId)) continue;
    synthSet.add(callId);
    result.push({
      type: outputType,
      call_id: callId,
      output: SYNTHETIC_TOOL_RESULT,
    });
    logger.warn("orphan_responses_call_synthesized", {
      type,
      call_id: callId,
    });
  }
  return result;
}
