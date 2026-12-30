// POST /api/providers/fetch-models-preview & POST /api/providers/:id/fetch-models
// Fetch available model IDs from upstream /models (admin only).
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../types";
import { providers } from "../../../db/schema";
import { createDb } from "../../../db";
import { decryptSecret } from "../../../lib/security";
import { fetchUpstream } from "../../../lib/upstream";
import { buildUpstreamHeaders } from "../../../providers/http-options";
import type { HttpOptions, ProviderConfig, ProviderType } from "../../../providers/types";
import { providerIdParamSchema } from "../types";

const FETCH_MODELS_TIMEOUT_MS = 10_000;

const previewFetchModelsSchema = z.object({
  type: z.enum(["openai", "anthropic", "gemini", "custom"]),
  baseUrl: z.string().url(),
  apiKey: z.string().min(1),
});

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

async function fetchModelsFromUpstream(params: {
  type: string;
  baseUrl: string;
  apiKey: string;
  httpOptions?: HttpOptions;
}): Promise<string[]> {
  const base = params.baseUrl.replace(/\/+$/, "");
  const isAnthropic = params.type === "anthropic";
  const isGemini = params.type === "gemini";
  const url = isAnthropic
    ? base.endsWith("/v1")
      ? `${base}/models`
      : `${base}/v1/models`
    : isGemini
      ? `${base}/models?pageSize=1000`
      : `${base}/models`;

  const defaultHeaders: Record<string, string> = isAnthropic
    ? { "x-api-key": params.apiKey, "anthropic-version": "2023-06-01" }
    : isGemini
      ? { "x-goog-api-key": params.apiKey }
      : { Authorization: `Bearer ${params.apiKey}` };

  const cfg: ProviderConfig = {
    type: (params.type === "custom" ? "openai" : params.type) as ProviderType,
    baseUrl: params.baseUrl,
    apiKey: params.apiKey,
    models: {},
    ...(params.httpOptions !== undefined ? { httpOptions: params.httpOptions } : {}),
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
  return [...new Set(extractModelIds(params.type, data))].sort();
}

export function fetchModelsRoute(app: Hono<AppEnv>): void {
  // Preview fetch for unsaved providers (/providers/new) — registered before /:id.
  app.post(
    "/fetch-models-preview",
    zValidator("json", previewFetchModelsSchema),
    async (c) => {
      const { type, baseUrl, apiKey } = c.req.valid("json");
      const models = await fetchModelsFromUpstream({ type, baseUrl, apiKey });
      return c.json({ success: true as const, models });
    },
  );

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

      const models = await fetchModelsFromUpstream({
        type: row.type,
        baseUrl: row.baseUrl,
        apiKey,
        httpOptions,
      });
      return c.json({ success: true as const, models });
    },
  );
}
