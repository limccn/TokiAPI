// OpenAI Responses API 入站转换（Responses 请求 → 内部 OpenAI Chat 形态）。
import type { Logger } from "../../lib/logger";
import { logger as moduleLogger } from "../../lib/logger";
import { sanitizeToolCallPairs } from "../../lib/tool-call-hygiene";
import { AdapterError } from "../types";
import { logDropped, type JsonObject } from "./shared";

/**
 * reasoning item 回传状态（Codex Responses Lite / GPT-5.6 系多轮历史重放）：
 * 提取的推理文本只挂给下一个 assistant 消息（OpenAI Responses 序列
 * [reasoning, message/function_call] 语义对齐）；下一条非 assistant → 丢弃 + 告警。
 */
interface PendingReasoning {
  /** 待挂载的推理文本（null = 无 pending）。 */
  text: string | null;
}

/**
 * include 白名单（R4）：仅放行 reasoning 可见性项，其余逐项丢弃 + 告警。
 * 白名单命中 → 返回 true（调用方据此设内部保留键 / 出站合成 reasoning 事件）。
 */
export const INCLUDE_REASONING_ALLOWED = new Set([
  "reasoning.summary_text",
  "reasoning.raw",
]);

/**
 * 服务端执行类 input item 白名单（10-14-web-search-call-unsupported）：识别 + 丢弃 + 告警
 * （不再 400，与 tool_search_call 先例同款分支）。这些 item 由上游服务端执行（web search /
 * file search / code interpreter / 图像生成 / MCP），无 Chat 对应物且**无 call_id 配对**
 * （mcp approval 对按 item id 关联、成对丢弃），丢弃不产生孤儿 tool 消息、不损失模型可见语义。
 * item 只经历史重放可达（verbatim 上游服务端执行过 / 历史来自外部后端如 ChatGPT），而 D7
 * 无状态重放 + `toInternal` 先于供应商候选循环（proxy.ts:421）⇒ 400 不可被故障转移自救、
 * 会永久毒化线程，故降级 drop+warn。
 * 配对类型（`computer_call`/`computer_call_output`、`custom_tool_call`/`custom_tool_call_output`）
 * 走 PAIRED_DROPPED_INPUT_ITEM_TYPES 的明确降级分支（逐项丢弃 + 告警，不再 400）。
 */
const DROPPED_INPUT_ITEM_TYPES = new Set([
  "web_search_call",
  "file_search_call",
  "code_interpreter_call",
  "image_generation_call",
  "mcp_call",
  "mcp_list_tools",
  "mcp_approval_request",
  "mcp_approval_response",
  // 2026-12-24（12-24-codex-v0180-protocol-adaptation，P0-2）：Codex v0.17x-0.180+ 与
  // Responses API 新增的上下文压缩及状态同步 item（Chat 上游无对应物，drop+warn 防 400 毒线程）。
  "compaction",
  "compaction_summary",
  "configuration_update",
  "item_reference",
]);

/**
 * 配对类型（call_id 成对）的明确降级名单（10-16 批次 1；2026-11-20 最新 Codex 真实重放触发；
 * 2026-12-24 P0-2 扩充环境工具 6 类）：
 * `custom_tool_call` / `computer_call` / `shell_call` / `local_shell_call` / `apply_patch_call`
 * 及其 `_output` 当前无 Chat 对应物。逐项丢弃 + 告警：两侧都丢 ⇒ 不产生孤儿 tool 消息；
 * 单边出现（中断历史）同样丢弃。verbatim 上游仍收到原始 body；convert 上游会丢失该工具历史
 * （已知损失，优于 toInternal 400 造成的线程永久毒化）。
 */
const PAIRED_DROPPED_INPUT_ITEM_TYPES = new Set([
  "custom_tool_call",
  "custom_tool_call_output",
  "computer_call",
  "computer_call_output",
  "shell_call",
  "shell_call_output",
  "local_shell_call",
  "local_shell_call_output",
  "apply_patch_call",
  "apply_patch_call_output",
]);

export function parseIncludeReasoning(body: JsonObject, logger: Logger): boolean {
  const includes = Array.isArray(body["include"])
    ? body["include"].filter((x): x is string => typeof x === "string")
    : [];
  let includeReasoning = false;
  for (const item of includes) {
    if (INCLUDE_REASONING_ALLOWED.has(item)) {
      includeReasoning = true;
    } else {
      logDropped(logger, `include.${item}`);
    }
  }
  return includeReasoning;
}

/** chat 侧消息 role（developer 归并为 system；OR：Responses developer 即 system 级指令）。 */
function toChatRole(role: unknown): string {
  return role === "developer" ? "system" : String(role);
}

/**
 * 无状态红线（D7）：Responses 服务端会话状态字段（previous_response_id / conversation）任一
 * 存在 → AdapterError（路由层归一 400，提示无状态 input items 用法）。
 *
 * 导出给两处调用（批次 9 前置 / 批次 3 边界 C）：
 * ① `buildInternalFromResponses` 原位（convert 路径，行为逐字节不变）；
 * ② `verbatim.ts verbatimRequest`（verbatim 路径**显式**执行）。
 * 去伴随化的动机：今天红线对 verbatim 请求经 proxy.ts「toInternal 无条件先于候选分派」
 * （:420）伴随生效——若将来 verbatim 候选跳过 toInternal（潜在优化），红线在 verbatim
 * 路径**静默消失**。显式执行让红线不再依赖该结构事实；两处共用同一函数与同一文案，
 * 「verbatim 抛 400」与「convert 抛 400」不可能漂移成两套措辞。
 */
export function assertStatelessResponsesBody(body: JsonObject): void {
  // 拒绝：Responses 服务端会话状态（D7）——Chat 是无状态协议，无法表达 → 400，提示无状态用法
  if (body["previous_response_id"] !== undefined) {
    throw new AdapterError(
      "previous_response_id is not supported by this gateway; include the full input items in each request (stateless mode)",
    );
  }
  if (body["conversation"] !== undefined) {
    throw new AdapterError(
      "conversation is not supported by this gateway; include the full input items in each request (stateless mode)",
    );
  }
}

// ============ 入站转换（Responses 请求 → 内部 OpenAI Chat 形态） ============

/**
 * 入站 Responses 请求 → 内部 OpenAI Chat Completions body（OR §2.1 / design §3.2）。
 * 字段级转换失败抛 AdapterError（路由 toInternalSafe 包装为 400）。
 * logger 可选（默认模块级 logger）：toInternal 注入点无请求上下文，仅用于丢弃告警。
 */
export function buildInternalFromResponses(
  body: JsonObject,
  logger: Logger = moduleLogger,
): JsonObject {
  // 拒绝：Responses 服务端会话状态（D7）——提取为 assertStatelessResponsesBody（verbatim
  // 路径同函数显式执行，见该函数注释）；convert 路径行为逐字节不变
  assertStatelessResponsesBody(body);

  const messages: JsonObject[] = [];
  // additional_tools items（Codex Responses Lite）携带的工具原始定义（hoist 到请求级 tools）
  const extraTools: unknown[] = [];
  // reasoning item 回传（Codex Responses Lite 多轮历史重放）：pendingReasoning 只挂给
  // 下一个 assistant 消息；跨 instructions/input 两次 pushItems 共享同一状态
  const pendingReasoning: PendingReasoning = { text: null };
  // instructions（string | items 数组）→ 顶部 system 消息（OR §2.1：与 input 组合为上下文）
  const instructions = body["instructions"];
  if (typeof instructions === "string") {
    if (instructions.length > 0) {
      messages.push({ role: "system", content: instructions });
    }
  } else if (Array.isArray(instructions)) {
    pushItems(messages, instructions, extraTools, pendingReasoning, logger);
  }

  // input（string 简写 | items 数组）→ messages
  const input = body["input"];
  if (typeof input === "string") {
    if (input.length > 0) {
      messages.push({ role: "user", content: input });
    }
  } else if (Array.isArray(input)) {
    pushItems(messages, input, extraTools, pendingReasoning, logger);
  } else {
    throw new AdapterError("input must be a string or an array of input items");
  }
  // 序列结束仍挂着的 pending（input 尾部 reasoning 后无 assistant 消息）→ 丢弃 + 告警
  dropPendingReasoning(pendingReasoning, logger);

  const internal: JsonObject = { model: body["model"], messages };
  // max_output_tokens → max_completion_tokens（1:1；两者口径一致，都含 reasoning tokens，OR §2.1）
  if (typeof body["max_output_tokens"] === "number") {
    internal["max_completion_tokens"] = body["max_output_tokens"];
  }
  if (typeof body["temperature"] === "number") {
    internal["temperature"] = body["temperature"];
  }
  if (typeof body["top_p"] === "number") {
    internal["top_p"] = body["top_p"];
  }
  // top_logprobs → Chat 需同时置 logprobs:true（OR §2.1；anthropic 上游白名单构造天然丢弃）
  if (typeof body["top_logprobs"] === "number") {
    internal["logprobs"] = true;
    internal["top_logprobs"] = body["top_logprobs"];
  }
  if (body["parallel_tool_calls"] === true || body["parallel_tool_calls"] === false) {
    internal["parallel_tool_calls"] = body["parallel_tool_calls"];
  }
  const tools = buildTools(mergeTools(body["tools"], extraTools), logger);
  if (tools.length > 0) {
    internal["tools"] = tools;
  }
  const toolChoice = buildToolChoice(body["tool_choice"], tools, logger);
  if (toolChoice !== null) {
    internal["tool_choice"] = toolChoice;
  }
  // text.format → response_format（json_schema / json_object；anthropic 上游白名单丢弃，OR §2.1）
  const responseFormat = buildResponseFormat(body["text"], logger);
  if (responseFormat !== null) {
    internal["response_format"] = responseFormat;
  }
  // reasoning.effort → reasoning_effort（summary/context/mode 丢弃，OR §2.1）
  const reasoningEffort = extractReasoningEffort(body["reasoning"], logger);
  if (reasoningEffort !== null) {
    internal["reasoning_effort"] = reasoningEffort;
  }
  if (body["stream"] === true) {
    internal["stream"] = true;
  }
  // R4：include 白名单（reasoning.summary_text / reasoning.raw）→ 内部保留键信号
  // （仅本地消费；openai 适配器剥离 `_gateway_` 前缀字段，不进上游）
  if (parseIncludeReasoning(body, logger)) {
    internal["_gateway_resp_include_reasoning"] = true;
  }

  // 丢弃 + 告警日志（OR §4 风险 1：OpenAI 平台专属参数，网关不承担服务端能力）
  for (const field of [
    "store",
    "metadata",
    "prompt_cache_key",
    "prompt_cache_options",
    "prompt_cache_retention",
    "moderation",
    "service_tier",
    "background",
    "prompt",
    "context_management",
    "truncation",
    "safety_identifier",
    "user",
    "stream_options",
    // client_metadata（Codex 恒发 x-codex-turn-metadata 对应的顶层字段）：纯 telemetry，
    // 无功能语义 → 丢弃 + 告警（Codex Responses Lite 全量适配）
    "client_metadata",
  ]) {
    if (body[field] !== undefined) {
      logDropped(logger, field);
    }
  }

  // 工具调用配对卫生（design §1.2/§1.3b）：instructions 与 input 共享同一 messages 数组，
  // 故在两者 pushItems 完成后单遍执行一次。
  sanitizeToolCallPairs(messages, logger);

  return internal;
}


/** input items 数组 → messages（逐条防御性转换；服务端执行类白名单 DROPPED_INPUT_ITEM_TYPES
 *  与配对类型 PAIRED_DROPPED_INPUT_ITEM_TYPES → drop+warn；其余不识别 item 类型 → 400）。
 *  extraTools：additional_tools items（Codex Responses Lite）携带的工具原始定义收集处。
 *  pendingReasoning：reasoning item 提取文本的挂载状态（只挂给下一个 assistant 消息）。 */
function pushItems(
  messages: JsonObject[],
  items: unknown[],
  extraTools: unknown[],
  pendingReasoning: PendingReasoning,
  logger: Logger,
): void {
  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") {
      continue;
    }
    const item = rawItem as JsonObject;
    const type = item["type"];
    if (type === undefined || type === "message") {
      pushMessageItem(messages, item, pendingReasoning, logger);
    } else if (type === "function_call") {
      pushFunctionCallItem(messages, item, pendingReasoning);
    } else if (type === "function_call_output") {
      // 非 assistant item → 未消费的 pending 丢弃（reasoning 只挂 assistant 消息）
      dropPendingReasoning(pendingReasoning, logger);
      pushFunctionCallOutputItem(messages, item);
    } else if (type === "reasoning") {
      // 推理项（Codex 多轮历史全量重放）：提取文本挂 pendingReasoning，由下一条
      // assistant 消息回传为 reasoning_content（thinking round-trip，Workstream B）；
      // summary/raw 皆缺 → 丢弃 + 告警（降级，语义与现一致）
      collectReasoningText(pendingReasoning, item, logger);
    } else if (type === "additional_tools") {
      // Codex Responses Lite（Codex ≥0.149.0 / GPT-5.6 系）：工具随 input[0] 承载、
      // 顶层 tools 置 null → hoist 到请求级工具列表（同 Bifrost/headroom），carrier 不产生消息
      dropPendingReasoning(pendingReasoning, logger);
      collectAdditionalTools(extraTools, item, logger);
    } else if (type === "tool_search_call" || type === "tool_search_output") {
      // tool_search 工具被网关丢弃 → 上游不产 call → 正常无回放；防御性降级（不再 400）：
      // 历史重放若带此类项，识别 + 丢弃 + 告警（理由记录：丢弃后发现工具丢失可接受，路径不可达）
      dropPendingReasoning(pendingReasoning, logger);
      logDropped(logger, `${type}_item`);
    } else if (typeof type === "string" && DROPPED_INPUT_ITEM_TYPES.has(type)) {
      // 服务端执行类 item（web_search_call 等 8 类白名单）：无 Chat 对应物且无 call_id 配对 →
      // 识别 + 丢弃 + 告警（不再 400）；与 tool_search 先例同款：pending reasoning 一并丢弃
      // （reasoning 只挂 assistant 消息）。与 tool_search 分支理由不同：白名单是真实可达路径的降级
      dropPendingReasoning(pendingReasoning, logger);
      logDropped(logger, `${type}_item`);
    } else if (
      typeof type === "string" &&
      PAIRED_DROPPED_INPUT_ITEM_TYPES.has(type)
    ) {
      // 10-16 批次 1（2026-11-20 最新 Codex 真实重放触发）：配对类型明确降级。逐项丢弃；
      // 两侧都丢 ⇒ 无孤儿 tool 消息。verbatim 上游仍收到原始 body；convert 上游丢失该工具
      // 历史（已知损失，优于 toInternal 400 导致的线程永久毒化）。
      dropPendingReasoning(pendingReasoning, logger);
      logger.warn("responses_paired_item_dropped", {
        type,
        ...(typeof item["call_id"] === "string"
          ? { call_id: item["call_id"] }
          : {}),
      });
    } else {
      // 真正未识别的 item 类型：无法映射 → 400（新配对类型先评估再入降级名单）
      throw new AdapterError(
        `Unsupported input item type '${String(type)}'`,
      );
    }
  }
}

/**
 * additional_tools item → 提取 tools 原始定义供请求级 hoist（Codex Responses Lite）。
 * 无 tools 数组 → 丢弃 + 告警（无工具可提升）。
 *
 * Functions 命名空间平面化：lite 契约把全部 function/freeform 工具包装进
 * `{type:"namespace", name:"functions", tools:[...]}`（子工具保持真实平名，
 * responses_lite.rs 断言 `{type:"function", name:"exec"}`）——不平面化则 hoist 后
 * 上游 tools 为空（= Codex #31894 症状在网关复现）。仅 functions 命名空间提取；
 * web / tool_search / collaboration 等命名空间保持原样 → buildTools 白名单丢弃 + 告警
 * （Codex 客户端执行语义 / 加密多智能体，chat 上游无对应物，Azure 剥离实践）。
 */
function collectAdditionalTools(
  extraTools: unknown[],
  item: JsonObject,
  logger: Logger,
): void {
  const rawTools = item["tools"];
  if (Array.isArray(rawTools)) {
    for (const tool of rawTools) {
      if (isFunctionsNamespace(tool)) {
        flattenFunctionsNamespace(extraTools, tool as JsonObject, logger);
      } else {
        extraTools.push(tool);
      }
    }
  } else {
    logDropped(logger, "additional_tools.tools");
  }
}

/** `{type:"namespace", name:"functions"}` 判定（lite 契约的可调工具包装容器）。 */
function isFunctionsNamespace(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") {
    return false;
  }
  const t = raw as JsonObject;
  return t["type"] === "namespace" && t["name"] === "functions";
}

/**
 * functions 命名空间 → 递归提取 `type:"function"` 叶子进 extraTools（平名直用，
 * 不包装不回填；重名由 mergeTools 既有按名去重处理）。子 namespace 递归（防御性，
 * lite 契约实际扁平）；其余类型（web/tool_search 等）→ 丢弃 + 告警。
 */
function flattenFunctionsNamespace(
  extraTools: unknown[],
  ns: JsonObject,
  logger: Logger,
): void {
  const sub = ns["tools"];
  if (!Array.isArray(sub)) {
    logDropped(logger, "additional_tools.namespace.tools");
    return;
  }
  let extracted = 0;
  for (const leaf of sub) {
    if (!leaf || typeof leaf !== "object") {
      continue;
    }
    const l = leaf as JsonObject;
    if (l["type"] === "function") {
      extraTools.push(leaf);
      extracted += 1;
    } else if (l["type"] === "namespace") {
      flattenFunctionsNamespace(extraTools, l, logger);
    } else {
      logDropped(
        logger,
        `additional_tools.namespace.${String(l["type"] ?? "unknown")}`,
      );
    }
  }
  if (extracted === 0) {
    logDropped(logger, "additional_tools.namespace.functions_empty");
  }
}

/**
 * reasoning item → 提取推理文本挂 pending（summary 数组取首个非空 summary_text.text——
 * 网关 R4 出站生成形态，Codex 原样回放；raw string 兜底）。皆缺 → 丢弃 + 告警。
 */
function collectReasoningText(
  pending: PendingReasoning,
  item: JsonObject,
  logger: Logger,
): void {
  const summary = item["summary"];
  if (Array.isArray(summary)) {
    for (const s of summary) {
      if (s && typeof s === "object") {
        const block = s as JsonObject;
        if (
          block["type"] === "summary_text" &&
          typeof block["text"] === "string" &&
          block["text"].length > 0
        ) {
          pending.text = block["text"];
          return;
        }
      }
    }
  }
  const raw = item["raw"];
  if (typeof raw === "string" && raw.length > 0) {
    pending.text = raw;
    return;
  }
  logDropped(logger, "reasoning_item (no summary/raw text)");
}

/** 未消费的 pending（下一条非 assistant 消息 / 序列结束）→ 丢弃 + 告警。 */
function dropPendingReasoning(pending: PendingReasoning, logger: Logger): void {
  if (pending.text !== null) {
    logDropped(logger, "reasoning_item (no following assistant message)");
    pending.text = null;
  }
}

/** assistant 消息挂载点：pending 非空 → 附 reasoning_content 并清空（只挂一次）。 */
function attachReasoningText(
  msg: JsonObject,
  pending: PendingReasoning,
): void {
  if (pending.text === null) {
    return;
  }
  msg["reasoning_content"] = pending.text;
  pending.text = null;
}

/**
 * 顶层 tools 与 additional_tools items 携带的工具合并（按函数名去重，顶层优先）。
 * Codex #31894 修复后存在顶层 + additional_tools 双写场景；去重防上游重复工具定义。
 */
function mergeTools(toolsRaw: unknown, extraTools: unknown[]): unknown[] {
  const result: unknown[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown): void => {
    if (!raw || typeof raw !== "object") {
      return;
    }
    const tool = raw as JsonObject;
    if (tool["type"] === "function" && typeof tool["name"] === "string") {
      if (seen.has(tool["name"])) {
        return;
      }
      seen.add(tool["name"]);
    }
    result.push(raw);
  };
  if (Array.isArray(toolsRaw)) {
    for (const tool of toolsRaw) {
      push(tool);
    }
  }
  for (const tool of extraTools) {
    push(tool);
  }
  return result;
}

/** message item（role user/assistant/system/developer + content）→ 对应 role 消息。 */
function pushMessageItem(
  messages: JsonObject[],
  item: JsonObject,
  pendingReasoning: PendingReasoning,
  logger: Logger,
): void {
  const role = item["role"];
  if (
    role !== "user" &&
    role !== "assistant" &&
    role !== "system" &&
    role !== "developer"
  ) {
    throw new AdapterError(`Unsupported message role '${String(role)}'`);
  }
  const chatRole = toChatRole(role);
  const content = item["content"];
  if (typeof content === "string") {
    const msg: JsonObject = { role: chatRole, content };
    finalizeMessage(msg, chatRole, pendingReasoning, logger);
    messages.push(msg);
    return;
  }
  if (Array.isArray(content)) {
    const textParts: string[] = [];
    const parts: unknown[] = [];
    let hasImage = false;
    for (const block of content) {
      if (!block || typeof block !== "object") {
        continue;
      }
      const b = block as JsonObject;
      const type = b["type"];
      if (type === "input_text" || type === "output_text") {
        // P0-3：assistant 多轮历史重放使用 output_text（含本网关 outbound/stream 输出形态）；
        // 此前被 else 分支丢弃会导致 convert 路径静默丢失全部历史 assistant 文本。
        if (typeof b["text"] === "string") {
          textParts.push(b["text"]);
        }
      } else if (type === "refusal") {
        if (typeof b["refusal"] === "string" && b["refusal"].length > 0) {
          textParts.push(b["refusal"]);
        }
      } else if (type === "input_image") {
        const image = inputImageToImageUrl(b, logger);
        if (image !== null) {
          parts.push(image);
          hasImage = true;
        }
      } else if (type === "input_file") {
        // input_file → Chat 无直接对应物（file_id 需服务端文件存储）→ 丢弃 + 告警
        logDropped(logger, "input_file");
      } else {
        // 其他内容块（output_text/reasoning_text 等回放形态）：非输入语义，丢弃 + 告警
        logDropped(logger, `content_block_${String(type)}`);
      }
    }
    if (textParts.length === 0 && parts.length === 0) {
      return; // 全丢弃 → 不产生消息（pending 保留：未消费，语义无漂移）
    }
    if (hasImage) {
      // 含图片 → parts 数组（text 块前置；与 anthropic 正向适配器内容块语义一致）
      if (textParts.length > 0) {
        parts.unshift(...textParts.map((text) => ({ type: "text", text })));
      }
      const msg: JsonObject = { role: chatRole, content: parts };
      finalizeMessage(msg, chatRole, pendingReasoning, logger);
      messages.push(msg);
    } else {
      // 纯文本：input_text 多块拼接为单条字符串（OR §2.1：Chat choices 无法表达多块）
      const msg: JsonObject = { role: chatRole, content: textParts.join("") };
      finalizeMessage(msg, chatRole, pendingReasoning, logger);
      messages.push(msg);
    }
    return;
  }
  if (content !== undefined && content !== null) {
    throw new AdapterError(
      "Message item content must be a string or an array of content blocks",
    );
  }
}

/**
 * 消息入队前的 reasoning 挂载/清理：assistant → 附 pending（只挂一次）；非 assistant
 * （user/system/developer）→ pending 丢弃 + 告警（reasoning 序列后跟非 assistant 消息）。
 */
function finalizeMessage(
  msg: JsonObject,
  chatRole: string,
  pendingReasoning: PendingReasoning,
  logger: Logger,
): void {
  if (chatRole === "assistant") {
    attachReasoningText(msg, pendingReasoning);
  } else {
    dropPendingReasoning(pendingReasoning, logger);
  }
}

/**
 * input_image 块 → image_url part（url 直透上游，网关不代拉取 → 无 SSRF 面）；
 * file_id（需服务端文件存储）→ 丢弃 + 告警。
 */
function inputImageToImageUrl(block: JsonObject, logger: Logger): unknown | null {
  const imageUrl = block["image_url"];
  if (typeof imageUrl === "string" && imageUrl.length > 0) {
    return { type: "image_url", image_url: { url: imageUrl } };
  }
  if (block["file_id"] !== undefined) {
    logDropped(logger, "input_image.file_id");
  }
  return null;
}

/** function_call item → assistant 消息 tool_calls（连续多个合并为一条 assistant 消息，避免交错）。 */
function pushFunctionCallItem(
  messages: JsonObject[],
  item: JsonObject,
  pendingReasoning: PendingReasoning,
): void {
  const name = item["name"];
  if (typeof name !== "string" || name.length === 0) {
    throw new AdapterError("function_call item requires a 'name'");
  }
  const callId = typeof item["call_id"] === "string" ? item["call_id"] : "";
  const args = item["arguments"];
  const argumentsRaw = typeof args === "string" ? args : JSON.stringify(args ?? {});
  const toolCall: JsonObject = {
    id: callId,
    type: "function",
    function: { name, arguments: argumentsRaw },
  };
  const last = messages[messages.length - 1];
  if (
    last !== undefined &&
    last["role"] === "assistant" &&
    last["content"] === null &&
    Array.isArray(last["tool_calls"])
  ) {
    // 合并进既有 assistant 消息：首个 function_call 已消费 pending（幂等 no-op）
    attachReasoningText(last, pendingReasoning);
    (last["tool_calls"] as unknown[]).push(toolCall);
    return;
  }
  const msg: JsonObject = { role: "assistant", content: null, tool_calls: [toolCall] };
  attachReasoningText(msg, pendingReasoning);
  messages.push(msg);
}

/** function_call_output item → tool 消息（output 数组 → JSON.stringify，OR §2.1）。 */
function pushFunctionCallOutputItem(
  messages: JsonObject[],
  item: JsonObject,
): void {
  const callId = typeof item["call_id"] === "string" ? item["call_id"] : "";
  const output = item["output"];
  messages.push({
    role: "tool",
    tool_call_id: callId,
    content:
      typeof output === "string" ? output : JSON.stringify(output ?? ""),
  });
}

/**
 * tools（扁平 FunctionTool）→ Chat 嵌套形态（{type:"function", function:{...}}）。
 * strict 从顶层挪入 function.strict（OR §2.1）；非 function 工具（内置工具）丢弃 + 告警（D7）。
 */
function buildTools(toolsRaw: unknown, logger: Logger): JsonObject[] {
  if (!Array.isArray(toolsRaw)) {
    return [];
  }
  const tools: JsonObject[] = [];
  for (const raw of toolsRaw) {
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const tool = raw as JsonObject;
    if (tool["type"] !== "function") {
      logDropped(logger, `tool_${String(tool["type"] ?? "unknown")}`);
      continue;
    }
    const name = tool["name"];
    if (typeof name !== "string" || name.length === 0) {
      continue;
    }
    const parametersRaw = tool["parameters"];
    const parameters =
      parametersRaw && typeof parametersRaw === "object" && !Array.isArray(parametersRaw)
        ? parametersRaw
        : { type: "object", properties: {} };
    const fn: JsonObject = { name, parameters };
    if (typeof tool["description"] === "string") {
      fn["description"] = tool["description"];
    }
    if (tool["strict"] === true || tool["strict"] === false) {
      fn["strict"] = tool["strict"];
    }
    // output_schema / allowed_callers / defer_loading：Chat 无对应物，丢弃（不进白名单 body）
    tools.push({ type: "function", function: fn });
  }
  return tools;
}

/**
 * tool_choice 映射（OR §2.1 / D7）：
 *   "auto" / "none" → 直通；"required" → 直通（无工具时降级 auto 防上游 400）；
 *   {type:"function",name} → {type:"function",function:{name}}（函数不在工具列表时降级 auto）；
 *   其他形态（custom/mcp/allowed_tools 等）→ 降级 auto + 告警。未提供 → null（不输出）。
 */
function buildToolChoice(
  toolChoice: unknown,
  tools: JsonObject[],
  logger: Logger,
): unknown {
  if (toolChoice === undefined || toolChoice === null) {
    return null;
  }
  if (typeof toolChoice === "string") {
    if (toolChoice === "auto" || toolChoice === "none") {
      return toolChoice;
    }
    if (toolChoice === "required") {
      if (tools.length === 0) {
        logger.warn("responses_tool_choice_downgraded", { from: "required", to: "auto" });
        return "auto";
      }
      return "required";
    }
    logger.warn("responses_tool_choice_downgraded", { from: toolChoice, to: "auto" });
    return "auto";
  }
  if (typeof toolChoice === "object" && !Array.isArray(toolChoice)) {
    const tc = toolChoice as JsonObject;
    if (tc["type"] === "function") {
      const name = tc["name"];
      if (typeof name !== "string" || name.length === 0) {
        throw new AdapterError("tool_choice {type:'function'} requires a 'name'");
      }
      const names = new Set(
        tools.map((t) => {
          const f = t["function"];
          return f && typeof f === "object"
            ? String((f as JsonObject)["name"] ?? "")
            : "";
        }),
      );
      if (!names.has(name)) {
        // 指定函数不在最终工具列表（或工具全被丢弃）→ 降级 auto（避免上游 400）
        logger.warn("responses_tool_choice_downgraded", { from: `function:${name}`, to: "auto" });
        return "auto";
      }
      return { type: "function", function: { name } };
    }
    // 其他形态（custom / mcp / shell / apply_patch / allowed_tools）：降级 auto + 告警（D7）
    logger.warn("responses_tool_choice_downgraded", {
      from: `type:${String(tc["type"] ?? "unknown")}`,
      to: "auto",
    });
    return "auto";
  }
  return null;
}

/** text.format → response_format（json_schema / json_object；其余格式与 text.verbosity 丢弃 + 告警）。 */
function buildResponseFormat(text: unknown, logger: Logger): unknown {
  if (!text || typeof text !== "object") {
    return null;
  }
  const textObj = text as JsonObject;
  // P1-3（Codex v0.180 --verbosity）：Chat 转换路径不透传 text.verbosity，显式告警而非静默忽略
  if (textObj["verbosity"] !== undefined) {
    logDropped(logger, "text.verbosity");
  }
  const format = textObj["format"];
  if (!format || typeof format !== "object") {
    return null;
  }
  const f = format as JsonObject;
  const type = f["type"];
  if (type === "json_schema") {
    const schema = f["schema"];
    if (!schema || typeof schema !== "object") {
      throw new AdapterError("text.format json_schema requires a 'schema' object");
    }
    const jsonSchema: JsonObject = {
      name: typeof f["name"] === "string" ? f["name"] : "response_schema",
      schema,
    };
    if (f["strict"] === true || f["strict"] === false) {
      jsonSchema["strict"] = f["strict"];
    }
    if (typeof f["description"] === "string") {
      jsonSchema["description"] = f["description"];
    }
    return { type: "json_schema", json_schema: jsonSchema };
  }
  if (type === "json_object") {
    return { type: "json_object" };
  }
  if (type !== "text") {
    logDropped(logger, `text.format_${String(type)}`);
  }
  return null; // "text" 为默认格式，无映射
}

/** reasoning.effort → reasoning_effort；summary/context/mode 丢弃 + 告警（OR §2.1）。 */
function extractReasoningEffort(reasoning: unknown, logger: Logger): string | null {
  if (!reasoning || typeof reasoning !== "object") {
    return null;
  }
  const r = reasoning as JsonObject;
  const effort = r["effort"];
  for (const field of ["summary", "context", "mode"]) {
    if (r[field] !== undefined) {
      logDropped(logger, `reasoning.${field}`);
    }
  }
  return typeof effort === "string" && effort.length > 0 ? effort : null;
}

