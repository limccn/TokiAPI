// 高级 HTTP 选项应用（PRD R2 + Wave 2 geoPolicy）：全适配器共享的 headers / body / 出站 GeoIP 伪装逻辑。
// 语义：geoPolicy 按 mode（strip/passthrough/spoof）处理出站地理与身份头；
// httpOptions.headers 与 userAgent 总是最后覆盖（显式覆盖永远优先）。

import type { IncomingRequestMeta, ProviderConfig } from "./types";

const GEO_STRIP_HEADERS: ReadonlySet<string> = new Set([
  "x-forwarded-for",
  "x-real-ip",
  "true-client-ip",
  "cf-connecting-ip",
  "cf-ipcountry",
]);

function stripGeoHeaders(headers: Record<string, string>): void {
  for (const key of Object.keys(headers)) {
    if (GEO_STRIP_HEADERS.has(key.toLowerCase())) {
      delete headers[key];
    }
  }
}

/**
 * 构造上游请求头：适配器默认值 → geoPolicy（strip/passthrough/spoof）→ 高级 HTTP 选项（强制覆盖）。
 * - 未配置 geoPolicy 等价于 mode="strip"（零回归，默认不泄露任何客户端 IP/GeoIP 头）。
 * - httpOptions.headers 同名覆盖默认头与 geoPolicy 产物（含认证头）。
 * - httpOptions.userAgent 存在时覆盖 User-Agent。
 */
export function buildUpstreamHeaders(
  defaults: Record<string, string>,
  cfg: ProviderConfig,
  incomingMeta?: IncomingRequestMeta,
): Record<string, string> {
  const headers = { ...defaults };
  const httpOptions = cfg.httpOptions;
  const geo = httpOptions?.geoPolicy;

  if (!geo || geo.mode === "strip") {
    stripGeoHeaders(headers);
  } else if (geo.mode === "passthrough" && incomingMeta !== undefined) {
    if (incomingMeta.ip) {
      headers["X-Forwarded-For"] = incomingMeta.ip;
      headers["X-Real-IP"] = incomingMeta.ip;
    }
    if (incomingMeta.country && geo.overrideCfHeaders === true) {
      headers["CF-IPCountry"] = incomingMeta.country;
    }
    if (incomingMeta.acceptLanguage) {
      headers["Accept-Language"] = incomingMeta.acceptLanguage;
    }
  } else if (geo.mode === "spoof") {
    stripGeoHeaders(headers);
    if (geo.ip) {
      headers["X-Forwarded-For"] = geo.ip;
      headers["X-Real-IP"] = geo.ip;
    }
    if (geo.country && geo.overrideCfHeaders === true) {
      headers["CF-IPCountry"] = geo.country;
    }
    if (geo.acceptLanguage) {
      headers["Accept-Language"] = geo.acceptLanguage;
    }
  }

  if (httpOptions === undefined) {
    return headers;
  }
  if (httpOptions.headers !== undefined) {
    Object.assign(headers, httpOptions.headers);
  }
  if (httpOptions.userAgent !== undefined) {
    headers["User-Agent"] = httpOptions.userAgent;
  }
  return headers;
}

/** body 强制覆盖（R2.4）：配置字段覆盖出站 body 同名字段（如 temperature）。 */
export function applyHttpBody<T extends Record<string, unknown>>(
  body: T,
  cfg: ProviderConfig,
): T {
  if (cfg.httpOptions?.body !== undefined) {
    Object.assign(body, cfg.httpOptions.body);
  }
  return body;
}
