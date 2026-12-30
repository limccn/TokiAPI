// POST /api/providers/:id/fetch-models — 从上游 /models 拉取可用模型 ID 列表（Wave 5，admin）。
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Hono } from "hono";
import type { AppEnv } from "../../../types";
import { providers } from "../../../db/schema";
import { createDb } from "../../../db";
import { decryptSecret } from "../../../lib/security";
import { fetchUpstream } from "../../../lib/upstream";
import { buildUpstreamHeaders } from "../../../providers/http-options";
import type { HttpOptions, ProviderConfig, ProviderType } from "../../../providers/types";
import { providerIdParamSchema } from "../types";

const FETCH_MODELS_TIMEOUT_MS = 10_000;

function extractModelIds(dialect: string, payload: unknown): string[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const obj = payload as Record<string, unknown>;
  if (dialect === "gemini" && Array.isArray(obj["models"])) {
    return obj["models"]
      .map((item) => {
        if (!item || typeof item !== "object") return "";
        const name = (item as Record<string, unknown>)["name"];
        return typeof name === "string" ? name.replace(/^models\//, "") : "";
      })
      .filter((id) => id.length > 0);
  }
  if (Array.isArray(obj["data"])) {
    return obj["data"]
      .map((item) => {
        if (!item || typeof item !== "object") return "";
        const id = (item as Record<string, unknown>)["id"];
        return typeof id === "string" ? id : "";
      })
      .filter((id) => id.length > 0);
  }
  return [];
}

export function fetchModelsRoute(app: Hono<AppEnv>): void {
  app.post(
    "/:id/fetch-models",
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
      const apiKey = await decryptSecret(row.apiKeyEnc, c.env.GATEWAY_SECRET_KEY);
      let httpOptions: HttpOptions | undefined;
      if (row.httpOptionsEnc) {
        try {
          httpOptions = JSON.parse(
            await decryptSecret(row.httpOptionsEnc, c.env.GATEWAY_SECRET_KEY),
          ) as HttpOptions;
        } catch {
          httpOptions = undefined;
        }
      }

      const base = row.baseUrl.replace(/\/+$/, "");
      const isAnthropic = row.type === "anthropic";
      const isGemini = row.type === "gemini";
      const url = isAnthropic
        ? base.endsWith("/v1")
          ? `${base}/models`
          : `${base}/v1/models`
        : `${base}/models`;

      const defaultHeaders: Record<string, string> = isAnthropic
        ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
        : isGemini
          ? { "x-goog-api-key": apiKey }
          : { Authorization: `Bearer ${apiKey}` };

      const cfg: ProviderConfig = {
        type: (row.type === "custom" ? "openai" : row.type) as ProviderType,
        baseUrl: row.baseUrl,
        apiKey,
        models: {},
        ...(httpOptions !== undefined ? { httpOptions } : {}),
      };

      const resp = await fetchUpstream(
        url,
        { method: "GET", headers: buildUpstreamHeaders(defaultHeaders, cfg) },
        FETCH_MODELS_TIMEOUT_MS,
      );
      if (!resp.ok) {
        throw new HTTPException(502, {
          message: `Upstream /models returned HTTP ${resp.status}`,
        });
      }
      const data: unknown = await resp.json();
      const models = [...new Set(extractModelIds(row.type, data))].sort();
      return c.json({ success: true as const, models });
    },
  );
}
