// GET /api/providers/balances — 读取已缓存的上游余额（无上游网络调用）
// POST /api/providers/sync-balances — 手动触发，并发查询全部支持余额接口的上游并写入 KV 缓存。
import type { Hono } from "hono";
import type { AppEnv } from "../../../types";
import { providers } from "../../../db/schema";
import { createDb } from "../../../db";
import type { ProviderCreditsOutput } from "../types";
import {
  creditsCacheKey,
  queryProviderCredits,
  supportsCreditsBalance,
} from "./credits";

export interface SyncProviderBalancesOutput {
  success: true;
  items: Record<string, ProviderCreditsOutput>;
  synced: number;
  failed: number;
  fetchedAt: string;
}

export function syncBalancesRoute(app: Hono<AppEnv>): void {
  app.get("/balances", async (c) => {
    const db = createDb(c.env);
    const rows = await db
      .select({ id: providers.id, baseUrl: providers.baseUrl })
      .from(providers);

    const supported = rows.filter((r) => supportsCreditsBalance(r.baseUrl));
    const entries = await Promise.all(
      supported.map(async (row) => {
        try {
          const raw = await c.env.CACHE_KV.get(creditsCacheKey(row.id));
          if (!raw) return null;
          return [String(row.id), JSON.parse(raw) as ProviderCreditsOutput] as const;
        } catch {
          return null;
        }
      }),
    );

    const items: Record<string, ProviderCreditsOutput> = {};
    for (const e of entries) {
      if (e !== null) {
        items[e[0]] = e[1];
      }
    }

    return c.json({ success: true as const, items });
  });

  app.post("/sync-balances", async (c) => {
    const logger = c.get("logger");
    const db = createDb(c.env);
    const rows = await db.select().from(providers);
    const supported = rows.filter((r) => supportsCreditsBalance(r.baseUrl));

    const results = await Promise.all(
      supported.map(async (row) => {
        const out = await queryProviderCredits(c.env, row);
        return [String(row.id), out] as const;
      }),
    );

    const items: Record<string, ProviderCreditsOutput> = {};
    let synced = 0;
    let failed = 0;
    for (const [id, out] of results) {
      items[id] = out;
      if (out.supported && out.ok) {
        synced += 1;
      } else if (out.supported) {
        failed += 1;
      }
    }

    logger.info("provider_balances_synced", {
      supportedCount: supported.length,
      synced,
      failed,
    });

    const payload: SyncProviderBalancesOutput = {
      success: true,
      items,
      synced,
      failed,
      fetchedAt: new Date().toISOString(),
    };
    return c.json(payload);
  });
}
