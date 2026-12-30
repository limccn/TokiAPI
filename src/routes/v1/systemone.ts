// TypeSafe AI Jev (System One) 入站路由配置（Wave 4）：POST /v1/systemone。
// 复用 proxyRouteWithOptions（鉴权、限流、余额、选路、熔断、响应缓存、延迟计费全链路继承）。
import type { ProxyEndpointOptions } from "./proxy";
import { AdapterError } from "../../providers/types";
import { systemOneInputSchema } from "./systemone-types";

function assertNonStreamingSystemOne(rawBody: Record<string, unknown>): void {
  if (rawBody["stream"] === true) {
    throw new AdapterError("System One decision models do not support streaming (set stream=false)");
  }
}

export const systemOneProxyOptions: ProxyEndpointOptions = {
  inputSchema: systemOneInputSchema,
  validateRawBody: assertNonStreamingSystemOne,
  deferToInternal: true,
  cachePrefix: "systemone:",
  inboundFace: "systemone",
};
