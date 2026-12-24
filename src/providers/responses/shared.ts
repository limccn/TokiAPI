// OpenAI Responses API 共享内部工具（ID 生成、类型、丢弃字段告警）。
import type { Logger } from "../../lib/logger";

export type JsonObject = Record<string, unknown>;

/** 合成 Responses response id（D8）：resp_ 前缀 + UUID 去连字符（Worker 环境 crypto 可用）。 */
export function newResponseId(): string {
  return `resp_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** 合成 message item id（D8）：msg_ 前缀。 */
export function newMessageItemId(): string {
  return `msg_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** 合成 function_call item id（D8）：call_ 前缀。 */
export function newFunctionCallId(): string {
  return `call_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** 合成 reasoning item id（R4）：rs_ 前缀（贴近 OpenAI Responses 官方 rs_ 惯例）。 */
export function newReasoningItemId(): string {
  return `rs_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** 丢弃字段告警（structured logger，snake_case；不落任何 token 值）。 */
export function logDropped(logger: Logger, field: string): void {
  logger.warn("responses_field_dropped", { field });
}
