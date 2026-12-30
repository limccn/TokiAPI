// POST /api/providers/:id/credits — 上游可用余额/Credit 只读诊断查询（admin）。
// 支持已核实公开余额接口的厂商：OpenRouter / DeepSeek / Moonshot-Kimi / SiliconFlow / b.ai；
// 其余厂商优雅返回 { supported: false }，零错误弹窗、零代理热路径侵入（严守 AC2）。
import { eq } from "drizzle-orm";
import { zValidator } from "@hono/zod-validator";
import { HTTPException } from "hono/http-exception";
import type { Hono } from "hono";
import type { AppEnv } from "../../../types";
import { providers, type Provider } from "../../../db/schema";
import { createDb } from "../../../db";
import { decryptSecret } from "../../../lib/security";
import { describeFetchFailure, fetchUpstream } from "../../../lib/upstream";
import { buildUpstreamHeaders } from "../../../providers/http-options";
import type { HttpOptions, ProviderConfig, ProviderType } from "../../../providers/types";
import { providerIdParamSchema, type ProviderCreditsOutput } from "../types";

const CREDITS_TIMEOUT_MS = 10_000;
const BAI_CREDITS_PER_USD = 1_000_000;
const CREDITS_CACHE_TTL_SEC = 86_400;

export function creditsCacheKey(providerId: number): string {
  return `provider:credits:${providerId}`;
}

function asObject(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asFiniteNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim().length > 0) {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

interface CreditsTarget {
  vendor: string;
  url: string;
  /** 可选回退路径（如 b.ai 部分网关挂 /v1/balance，部分挂 /balance）。 */
  fallbackUrl?: string;
  parse: (payload: unknown) => {
    currency: string;
    balance: number | null;
    totalCredits?: number;
    totalUsage?: number;
    details?: string;
  };
}

function resolveCreditsTarget(baseUrl: string): CreditsTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();

  if (host === "openrouter.ai" || host.endsWith(".openrouter.ai")) {
    return {
      vendor: "OpenRouter",
      url: "https://openrouter.ai/api/v1/credits",
      parse(payload) {
        const data = asObject(asObject(payload)?.["data"]);
        const totalCredits = asFiniteNumber(data?.["total_credits"]);
        const totalUsage = asFiniteNumber(data?.["total_usage"]);
        const balance =
          totalCredits !== null && totalUsage !== null
            ? Number((totalCredits - totalUsage).toFixed(4))
            : null;
        return {
          currency: "USD",
          balance,
          ...(totalCredits !== null ? { totalCredits } : {}),
          ...(totalUsage !== null ? { totalUsage } : {}),
          details:
            totalCredits !== null && totalUsage !== null
              ? `Total $${totalCredits.toFixed(2)} · Used $${totalUsage.toFixed(4)}`
              : undefined,
        };
      },
    };
  }

  if (host === "api.deepseek.com" || host.endsWith(".deepseek.com")) {
    return {
      vendor: "DeepSeek",
      url: "https://api.deepseek.com/user/balance",
      parse(payload) {
        const obj = asObject(payload);
        const infos = Array.isArray(obj?.["balance_infos"]) ? obj["balance_infos"] : [];
        const first = asObject(infos[0]);
        const currency = typeof first?.["currency"] === "string" ? first["currency"] : "CNY";
        const balance = asFiniteNumber(first?.["total_balance"]);
        const granted = asFiniteNumber(first?.["granted_balance"]);
        const topped = asFiniteNumber(first?.["topped_up_balance"]);
        const parts: string[] = [];
        if (topped !== null) parts.push(`Topped up: ${topped}`);
        if (granted !== null) parts.push(`Granted: ${granted}`);
        return {
          currency,
          balance,
          details: parts.length > 0 ? parts.join(" · ") : undefined,
        };
      },
    };
  }

  if (host === "api.moonshot.ai" || host === "api.moonshot.cn") {
    const isCn = host.endsWith(".cn");
    return {
      vendor: isCn ? "Moonshot / Kimi (CN)" : "Moonshot / Kimi (Global)",
      url: `${parsed.origin}/v1/users/me/balance`,
      parse(payload) {
        const data = asObject(asObject(payload)?.["data"]);
        const balance = asFiniteNumber(data?.["available_balance"]);
        const cash = asFiniteNumber(data?.["cash_balance"]);
        const voucher = asFiniteNumber(data?.["voucher_balance"]);
        const parts: string[] = [];
        if (cash !== null) parts.push(`Cash: ${cash}`);
        if (voucher !== null) parts.push(`Voucher: ${voucher}`);
        return {
          currency: isCn ? "CNY" : "USD",
          balance,
          details: parts.length > 0 ? parts.join(" · ") : undefined,
        };
      },
    };
  }

  if (host === "api.siliconflow.cn" || host === "api.siliconflow.com") {
    return {
      vendor: "SiliconFlow",
      url: `${parsed.origin}/v1/user/info`,
      parse(payload) {
        const data = asObject(asObject(payload)?.["data"]);
        const balance =
          asFiniteNumber(data?.["totalBalance"]) ?? asFiniteNumber(data?.["balance"]);
        return {
          currency: host.endsWith(".cn") ? "CNY" : "USD",
          balance,
        };
      },
    };
  }

  if (host === "api.b.ai" || host.endsWith(".b.ai")) {
    return {
      vendor: "b.ai",
      url: `${parsed.origin}/v1/balance`,
      fallbackUrl: `${parsed.origin}/balance`,
      parse(payload) {
        const obj = asObject(payload);
        const data = asObject(obj?.["data"]);
        const rawCredits =
          asFiniteNumber(data?.["personal_balance"]) ??
          asFiniteNumber(data?.["balance"]) ??
          asFiniteNumber(data?.["credits"]) ??
          asFiniteNumber(obj?.["personal_balance"]) ??
          asFiniteNumber(obj?.["balance"]) ??
          asFiniteNumber(obj?.["credits"]);
        const balance =
          rawCredits !== null ? Number((rawCredits / BAI_CREDITS_PER_USD).toFixed(4)) : null;
        return {
          currency: "USD",
          balance,
          ...(rawCredits !== null
            ? {
                details: `Raw: ${Math.round(rawCredits).toLocaleString("en-US")} credits (1,000,000 = $1)`,
              }
            : {}),
        };
      },
    };
  }

  return null;
}

export function supportsCreditsBalance(baseUrl: string): boolean {
  return resolveCreditsTarget(baseUrl) !== null;
}

export async function queryProviderCredits(
  env: AppEnv["Bindings"],
  row: Pick<Provider, "id" | "type" | "baseUrl" | "apiKeyEnc" | "httpOptionsEnc">,
): Promise<ProviderCreditsOutput> {
  const target = resolveCreditsTarget(row.baseUrl);
  if (target === null) {
    return {
      success: true,
      supported: false,
      reason: "This upstream does not expose a public API-key credit balance endpoint.",
    };
  }

  let out: ProviderCreditsOutput;
  if (!row.apiKeyEnc) {
    out = {
      success: true,
      supported: true,
      vendor: target.vendor,
      ok: false,
      error: "API key not configured",
    };
  } else {
    const apiKey = await decryptSecret(row.apiKeyEnc, env.GATEWAY_SECRET_KEY);
    let httpOptions: HttpOptions | undefined;
    if (row.httpOptionsEnc) {
      try {
        httpOptions = JSON.parse(
          await decryptSecret(row.httpOptionsEnc, env.GATEWAY_SECRET_KEY),
        ) as HttpOptions;
      } catch {
        httpOptions = undefined;
      }
    }

    const cfg: ProviderConfig = {
      type: (row.type === "custom" ? "openai" : row.type) as ProviderType,
      baseUrl: row.baseUrl,
      apiKey,
      models: {},
      ...(httpOptions !== undefined ? { httpOptions } : {}),
    };

    try {
      const headers = buildUpstreamHeaders({ Authorization: `Bearer ${apiKey}` }, cfg);
      let resp = await fetchUpstream(
        target.url,
        { method: "GET", headers },
        CREDITS_TIMEOUT_MS,
      );
      if (resp.status === 404 && target.fallbackUrl) {
        resp = await fetchUpstream(
          target.fallbackUrl,
          { method: "GET", headers },
          CREDITS_TIMEOUT_MS,
        );
      }
      if (!resp.ok) {
        out = {
          success: true,
          supported: true,
          vendor: target.vendor,
          ok: false,
          error: `HTTP ${resp.status} ${resp.statusText}`.trim(),
        };
      } else {
        const json: unknown = await resp.json();
        const parsed = target.parse(json);
        out = {
          success: true,
          supported: true,
          vendor: target.vendor,
          ok: true,
          currency: parsed.currency,
          balance: parsed.balance,
          ...(parsed.totalCredits !== undefined ? { totalCredits: parsed.totalCredits } : {}),
          ...(parsed.totalUsage !== undefined ? { totalUsage: parsed.totalUsage } : {}),
          ...(parsed.details !== undefined ? { details: parsed.details } : {}),
        };
      }
    } catch (error) {
      out = {
        success: true,
        supported: true,
        vendor: target.vendor,
        ok: false,
        error: describeFetchFailure(error, CREDITS_TIMEOUT_MS),
      };
    }
  }

  // 缓存最近一次手动查询结果（24h），供 /providers 列表刷新后回显
  try {
    await env.CACHE_KV.put(creditsCacheKey(row.id), JSON.stringify(out), {
      expirationTtl: CREDITS_CACHE_TTL_SEC,
    });
  } catch {
    // 缓存写入失败不影响接口返回
  }
  return out;
}

export function creditsProviderRoute(app: Hono<AppEnv>): void {
  app.post(
    "/:id/credits",
    zValidator("param", providerIdParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = createDb(c.env);
      const row = await db.query.providers.findFirst({
        where: eq(providers.id, id),
      });
      if (!row) {
        throw new HTTPException(404, { message: "Provider not found" });
      }
      const out = await queryProviderCredits(c.env, row);
      return c.json(out);
    },
  );
}
