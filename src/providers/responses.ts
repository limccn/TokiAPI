// OpenAI Responses API 入站协议适配（D1-D8）barrel 出口（Phase 3B 拆分自单文件，保持既有 import 零改动）。
export {
  assertStatelessResponsesBody,
  buildInternalFromResponses,
  INCLUDE_REASONING_ALLOWED,
  parseIncludeReasoning,
} from "./responses/inbound";
export {
  toResponsesUsage,
  transformResponseToResponses,
} from "./responses/outbound";
export {
  createStreamToResponsesTransform,
  transformStreamToResponses,
} from "./responses/stream";
