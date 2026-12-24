// Anthropic Token Counting 透传端点（12-24-anthropic-claude-code-adaptation，A-P0-1）：
// POST /v1/messages/count_tokens、POST /anthropic/v1/messages/count_tokens、
// POST /anthropic/messages/count_tokens。
// 锁定决策（2026-12-24）：
// - D1：简洁纯透传；仅 openai 方言候选返回 Anthropic 形态 404 not_found_error；
//   上游自身返回 404 等非 2xx 原样回传（已知坑：OpenRouter/DeepSeek 等不支持上游返回 404
//   时 Claude Code 可能回退 max_tokens:1 探测，本地估算兜底延后至 P2 批次）。
// - D2：仅取首个 dialect === "anthropic" 的 messages 面候选，不做跨候选故障转移。
// - 零计费副作用：不扣余额、不写 request_logs、不入 BILLING_QUEUE；但经网关鉴权与限流。
// - 订阅上游前瞻：复用 buildUpstreamHeaders（继承 Bearer 覆盖与未来动态凭证机制）。
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { AppEnv } from "../../types";
import { createDb } from "../../db";
import { decryptSecret } from "../../lib/security";
import { maskModelInErrorMessage } from "../../lib/model-mask";
import { resolveModelId, strip1mSuffix } from "../../lib/model-id";
import { fetchUpstream, UpstreamTimeoutError } from "../../lib/upstream";
import { anthropicMessagesUrl } from "../../providers/anthropic";
import { selectEndpoint } from "../../providers/endpoints";
import { buildUpstreamHeaders } from "../../providers/http-options";
import type { ProviderConfig } from "../../providers/types";
import { gatewayRateLimit } from "./rate-limit";
import { resolveCandidates } from "./proxy";

const COUNT_TOKENS_TIMEOUT_CAP_MS = 15_000;

const countTokensInputSchema = z
  .object({
    model: z.string().min(1),
    messages: z.array(z.unknown()),
  })
  .passthrough();

function toContentStatus(status: number): ContentfulStatusCode {
  if (status >= 200 && status <= 599 && status !== 204 && status !== 304) {
    return status as ContentfulStatusCode;
  }
  return 502;
}

export function registerCountTokensRoute(app: Hono<AppEnv>, path: string): void {
  app.post(
    path,
    gatewayRateLimit(),
    zValidator("json", countTokensInputSchema),
    async (c) => {
      const logger = c.get("logger");
      const auth = c.get("gatewayAuth");
      const rawBody = c.req.valid("json") as Record<string, unknown>;
      const model = typeof rawBody["model"] === "string" ? rawBody["model"] : "";
      const billingModel = strip1mSuffix(model);
      const db = createDb(c.env);

      const candidates = await resolveCandidates(db, model, logger, "messages");
      if (candidates.length === 0) {
        return c.json(
          {
            error: {
              message: `The model '${model}' does not exist or you do not have access to it.`,
            },
          },
          404,
        );
      }

      // D2：只取首个具备 dialect === "anthropic" messages 面的候选（不做故障转移）
      let pickedCand: (typeof candidates)[number] | null = null;
      let pickedEndpointUrl: string | null = null;
      for (const cand of candidates) {
        const endpoint = selectEndpoint(cand.resolved, "messages", "chat");
        if (endpoint !== null && endpoint.dialect === "anthropic") {
          pickedCand = cand;
          pickedEndpointUrl = endpoint.endpointUrl;
          break;
        }
      }

      if (pickedCand === null || pickedEndpointUrl === null) {
        // D1：仅 openai 方言候选 → Anthropic 形态 404（由外层 error-adapt 统一改写）
        // P2 预留扩展点：如需规避 Claude Code max_tokens:1 回退，可在此接入本地估算器。
        return c.json(
          {
            error: {
              message: "count_tokens requires an Anthropic-dialect provider",
            },
          },
          404,
        );
      }

      let upstreamKey: string;
      try {
        upstreamKey = await decryptSecret(pickedCand.apiKeyEnc, c.env.GATEWAY_SECRET_KEY);
      } catch (error) {
        logger.error("count_tokens_key_decrypt_failed", {
          providerId: pickedCand.providerId,
          error: error instanceof Error ? error.message : String(error),
        });
        return c.json({ error: { message: "Provider credential error" } }, 500);
      }

      let httpOptions: ProviderConfig["httpOptions"];
      if (pickedCand.httpOptionsEnc !== null) {
        try {
          const parsed: unknown = JSON.parse(
            await decryptSecret(pickedCand.httpOptionsEnc, c.env.GATEWAY_SECRET_KEY),
          );
          httpOptions =
            parsed && typeof parsed === "object" && !Array.isArray(parsed)
              ? (parsed as ProviderConfig["httpOptions"])
              : undefined;
        } catch (error) {
          logger.warn("http_options_decrypt_failed", {
            providerId: pickedCand.providerId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      const upstreamModel = resolveModelId(pickedCand.models, model).upstream;
      const cfg: ProviderConfig = {
        type: "anthropic",
        baseUrl: pickedCand.baseUrl,
        apiKey: upstreamKey,
        models: pickedCand.models,
        ...(httpOptions !== undefined ? { httpOptions } : {}),
        ...(pickedCand.upstreamTimeoutMs !== null
          ? { upstreamTimeoutMs: pickedCand.upstreamTimeoutMs }
          : {}),
      };
      const anthropicBeta = c.req.header("anthropic-beta");
      // pickedEndpointUrl 恒以 /messages 结尾（由 anthropicMessagesUrl 构造），兜底保证后缀一致
      const baseMessagesUrl = pickedEndpointUrl.endsWith("/messages")
        ? pickedEndpointUrl
        : anthropicMessagesUrl(pickedCand.baseUrl);
      const targetUrl = `${baseMessagesUrl}/count_tokens`;
      const headers = buildUpstreamHeaders(
        {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
          ...(anthropicBeta !== undefined ? { "anthropic-beta": anthropicBeta } : {}),
        },
        cfg,
      );
      const timeoutMs =
        cfg.upstreamTimeoutMs !== undefined
          ? Math.min(cfg.upstreamTimeoutMs, COUNT_TOKENS_TIMEOUT_CAP_MS)
          : COUNT_TOKENS_TIMEOUT_CAP_MS;

      let upstreamResp: Response;
      try {
        upstreamResp = await fetchUpstream(
          targetUrl,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ ...rawBody, model: upstreamModel }),
          },
          timeoutMs,
        );
      } catch (error) {
        const isTimeout = error instanceof UpstreamTimeoutError;
        logger.warn("count_tokens_upstream_failed", {
          providerId: pickedCand.providerId,
          model: billingModel,
          reason: isTimeout ? "timeout" : "network",
        });
        return c.json(
          {
            error: {
              message: isTimeout
                ? error.message
                : "Failed to reach upstream provider for count_tokens",
            },
          },
          isTimeout ? 504 : 502,
        );
      }

      logger.info("count_tokens_forwarded", {
        ...(auth !== undefined ? { keyId: auth.key.id } : {}),
        providerId: pickedCand.providerId,
        model: billingModel,
        status: upstreamResp.status,
      });

      const rawText = await upstreamResp.text();
      if (upstreamResp.ok) {
        return c.body(rawText, {
          status: toContentStatus(upstreamResp.status),
          headers: { "Content-Type": "application/json" },
        });
      }

      // 非 2xx（含上游自身 404/405/501）：原样回传状态码，并对错误文本做模型名伪装
      // P2 预留扩展点：若线上日志观测到大量 404 伴随 max_tokens:1 回退，可在此挂接本地估算器。
      const maskedText = maskModelInErrorMessage(rawText, model, upstreamModel);
      return c.body(maskedText, {
        status: toContentStatus(upstreamResp.status),
        headers: {
          "Content-Type": upstreamResp.headers.get("content-type") ?? "application/json",
        },
      });
    },
  );
}
