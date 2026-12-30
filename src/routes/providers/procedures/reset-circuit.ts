// POST /api/providers/:id/reset-circuit — 手动清除 Provider 断路器状态（Wave 5，admin）。
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Hono } from "hono";
import type { AppEnv } from "../../../types";
import { providers } from "../../../db/schema";
import { createDb } from "../../../db";
import { resetCircuit } from "../../../lib/provider-router";
import { providerIdParamSchema } from "../types";

export function resetCircuitRoute(app: Hono<AppEnv>): void {
  app.post(
    "/:id/reset-circuit",
    zValidator("param", providerIdParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = createDb(c.env);
      const existing = await db.query.providers.findFirst({
        where: eq(providers.id, id),
        columns: { id: true },
      });
      if (!existing) {
        throw new HTTPException(404, { message: "Provider not found" });
      }
      await resetCircuit(c.env.CACHE_KV, id);
      c.get("logger").info("provider_circuit_reset", { providerId: id });
      return c.json({ success: true as const });
    },
  );
}
