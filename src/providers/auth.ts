// 统一上游凭据解析器（Wave 3 Phase 2 + Wave 5 Batch C 共用唯一入口）：
//   1. 支持单渠道多 Key 加密池（apiKeysPoolEnc）：按亲和哈希选取健康 Key，单 Key 独立冷却；
//   2. 支持 GitHub Copilot 官方短效 token 交换（auth_mode === "copilot_oauth"），结果缓存于 CACHE_KV；
//   3. 严守 AC2：按 authMode 与配置列驱动，零厂商名分支。
import { decryptSecret } from "../lib/security";
import { fnv1a32 } from "../lib/provider-router";
import { fetchUpstream } from "../lib/upstream";

export type ProviderAuthMode =
  | "api_key"
  | "subscription_key"
  | "copilot_oauth"
  | "oauth_passthrough";

export interface ResolveCredentialInput {
  providerId: number;
  authMode?: string | null;
  apiKeyEnc: string;
  apiKeysPoolEnc?: string | null;
  secretKey: string;
  kv: KVNamespace;
  affinitySeed: string | number;
}

export interface ResolvedCredential {
  apiKey: string;
  /** 命中多 Key 池时的索引（单 Key 为 null）。 */
  keyIndex: number | null;
}

const COPILOT_TOKEN_URL = "https://api.github.com/copilot_internal/v2/token";
const COPILOT_EXCHANGE_TIMEOUT_MS = 10_000;
const COPILOT_KV_PREFIX = "copilot_tok:";
const KEY_CIRCUIT_PREFIX = "circuit_key:";

export function keyCircuitKey(providerId: number, keyIndex: number): string {
  return `${KEY_CIRCUIT_PREFIX}${providerId}:k${keyIndex}`;
}

export async function markKeyCooldown(
  kv: KVNamespace,
  providerId: number,
  keyIndex: number,
  ttlSeconds = 60,
): Promise<void> {
  await kv.put(keyCircuitKey(providerId, keyIndex), "1", {
    expirationTtl: Math.max(60, ttlSeconds),
  });
}

async function selectFromKeyPool(
  pool: readonly string[],
  providerId: number,
  affinitySeed: string | number,
  kv: KVNamespace,
): Promise<ResolvedCredential> {
  const startIdx = fnv1a32(String(affinitySeed)) % pool.length;
  for (let offset = 0; offset < pool.length; offset++) {
    const idx = (startIdx + offset) % pool.length;
    const candidate = pool[idx];
    if (!candidate) continue;
    const cooled = await kv.get(keyCircuitKey(providerId, idx));
    if (cooled === null) {
      return { apiKey: candidate, keyIndex: idx };
    }
  }
  // 全部都在冷却时退回首选索引（由上游报错或熔断接管）
  return { apiKey: pool[startIdx] ?? pool[0] ?? "", keyIndex: startIdx };
}

async function exchangeCopilotToken(
  providerId: number,
  githubToken: string,
  kv: KVNamespace,
): Promise<string> {
  const cacheKey = `${COPILOT_KV_PREFIX}${providerId}`;
  const cached = await kv.get(cacheKey);
  if (cached !== null && cached.length > 0) {
    return cached;
  }
  const resp = await fetchUpstream(
    COPILOT_TOKEN_URL,
    {
      method: "GET",
      headers: {
        Authorization: `token ${githubToken}`,
        Accept: "application/json",
        "User-Agent": "TokiAPI/1.0",
      },
    },
    COPILOT_EXCHANGE_TIMEOUT_MS,
  );
  if (!resp.ok) {
    throw new Error(`GitHub Copilot token exchange failed: HTTP ${resp.status}`);
  }
  const body = (await resp.json()) as Record<string, unknown>;
  const token = typeof body["token"] === "string" ? body["token"] : "";
  if (!token) {
    throw new Error("GitHub Copilot token exchange returned empty token");
  }
  const expiresAt = typeof body["expires_at"] === "number" ? body["expires_at"] : 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = expiresAt > nowSec + 120 ? expiresAt - nowSec - 60 : 600;
  await kv.put(cacheKey, token, { expirationTtl: Math.max(60, ttl) });
  return token;
}

/**
 * 解析本次上游请求使用的明文凭据。
 * - 单 Key + api_key：直接解密 `apiKeyEnc`（零额外 KV/网络 I/O）。
 * - 多 Key 池：优先从 `apiKeysPoolEnc` 挑健康 Key。
 * - `copilot_oauth`：使用 GitHub OAuth/PAT 换取短效 Copilot token 并缓存至 CACHE_KV。
 */
export async function resolveUpstreamCredential(
  input: ResolveCredentialInput,
): Promise<ResolvedCredential> {
  let baseKey: string;
  let keyIndex: number | null = null;

  if (input.apiKeysPoolEnc && input.apiKeysPoolEnc.length > 0) {
    const rawPool = await decryptSecret(input.apiKeysPoolEnc, input.secretKey);
    let parsedPool: string[] = [];
    try {
      const arr: unknown = JSON.parse(rawPool);
      if (Array.isArray(arr)) {
        parsedPool = arr.filter((k): k is string => typeof k === "string" && k.length > 0);
      }
    } catch {
      parsedPool = [];
    }
    if (parsedPool.length > 0) {
      const picked = await selectFromKeyPool(
        parsedPool,
        input.providerId,
        input.affinitySeed,
        input.kv,
      );
      baseKey = picked.apiKey;
      keyIndex = picked.keyIndex;
    } else {
      baseKey = await decryptSecret(input.apiKeyEnc, input.secretKey);
    }
  } else {
    baseKey = await decryptSecret(input.apiKeyEnc, input.secretKey);
  }

  if (input.authMode === "copilot_oauth") {
    const shortLived = await exchangeCopilotToken(input.providerId, baseKey, input.kv);
    return { apiKey: shortLived, keyIndex };
  }

  return { apiKey: baseKey, keyIndex };
}
