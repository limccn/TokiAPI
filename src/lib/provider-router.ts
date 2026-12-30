// 多 Upstream 路由纯函数层（design.md §2）：候选池选择 + FNV-1a 哈希槽位分配 + 断路器读写。
// 无状态、确定性、零共享存储：分配只需 keyId（integer），无需轮询计数器或跨请求状态。
// 断路器 KV 由调用方注入（复用 CACHE_KV，键前缀 `circuit:` 与缓存键隔离）。
// 单候选短路保证：|C|==1 时调用方不应进入本模块的 KV/重试路径，行为与现状逐字节一致。
import type { Provider } from "../db/schema";

export interface RouteCandidate {
  providerId: number;
  weight: number;
  /** 优先级梯队（Wave 5）：越大越优先，缺省 0。 */
  priority?: number;
  /** 路由分组（Wave 5）：缺省 "default"。 */
  routeGroup?: string;
}

/** 上游失败分类 → 断路器 reason（保留分类供管理面展示/诊断）。 */
export type CircuitReason = "network" | "timeout" | "5xx" | "429" | "auth" | "quota";

export const CIRCUIT_KEY_PREFIX = "circuit:";
/**
 * 断路器 TTL：临时故障 60s（Cloudflare KV 最小 TTL）；
 * 凭据失效/配额耗尽（auth/quota，401/402）600s 长冷却，避免反复撞死号。
 */
export const CIRCUIT_TTL_SECONDS: Record<CircuitReason, number> = {
  network: 60,
  timeout: 60,
  "5xx": 60,
  "429": 60,
  auth: 600,
  quota: 600,
};

/** DB providers 行 → 候选（weight 缺失/非法按 1 兜底，防御性）。 */
export function toCandidates(rows: Provider[]): RouteCandidate[] {
  return rows.map((r) => ({
    providerId: r.id,
    weight: typeof r.weight === "number" && r.weight >= 1 ? r.weight : 1,
    priority: typeof r.priority === "number" ? r.priority : 0,
    routeGroup: typeof r.routeGroup === "string" && r.routeGroup.length > 0 ? r.routeGroup : "default",
  }));
}

/**
 * FNV-1a 32 位（确定性、同步，跨运行时一致）。
 * Math.imul 保证 32 位乘法精确（普通乘法的 2^56 乘积会丢精度）。
 */
export function fnv1a32(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash = Math.imul(hash ^ str.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** 权重 → 累加上界区间（半开区间 [cum[i-1], cum[i]) 归属候选 i；总槽位 = Σweight）。 */
export function buildSlotMap(candidates: RouteCandidate[]): { cum: number[]; total: number } {
  const cum: number[] = [];
  let acc = 0;
  for (const c of candidates) {
    acc += Math.max(1, Math.floor(c.weight));
    cum.push(acc);
  }
  return { cum, total: acc };
}

/**
 * 索引访问守卫：越界抛 RangeError（调用方保证在界内，防御性兜底）。
 * 仓库 lint 禁用非空断言，统一用显式守卫模式。
 */
export function atOrThrow<T>(items: readonly T[], index: number, label: string): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`${label}: index ${index} out of bounds`);
  }
  return item;
}

/** hash 落点 → 候选下标（候选数少（≤ 数百），线性扫描即可，无分配开销）。 */
export function pickIndex(slot: number, map: { cum: number[]; total: number }): number {
  const s = slot % map.total;
  let i = 0;
  for (const bound of map.cum) {
    // cum 恒非空且升序（buildSlotMap 保证至少一项）；落点必落在某区间内
    if (s < bound) {
      return i;
    }
    i++;
  }
  return map.cum.length - 1;
}

/**
 * 亲和哈希选择：同 affinitySeed（sessionId / prompt_cache_key / keyId）+ 同候选池恒同落点（粘性）；
 * 权重按槽位比例分配。单候选直接返回（零计算）。
 */
export function pickProvider(
  candidates: RouteCandidate[],
  affinitySeed: number | string,
): RouteCandidate {
  if (candidates.length === 1) {
    return atOrThrow(candidates, 0, "pickProvider");
  }
  const map = buildSlotMap(candidates);
  return atOrThrow(candidates, pickIndex(fnv1a32(String(affinitySeed)), map), "pickProvider");
}

/** 断路器键（CACHE_KV 复用；与缓存键（keyId:model:hash）前缀隔离，无冲突）。 */
export function circuitKey(providerId: number): string {
  return `${CIRCUIT_KEY_PREFIX}${providerId}`;
}

/** 断路器读：有值即断路（open 态）；null 即健康。 */
export async function isCircuitOpen(kv: KVNamespace, providerId: number): Promise<boolean> {
  return (await readCircuit(kv, providerId)) !== null;
}

/** 断路器详情读（管理面展示用）：返回断路时间与原因；健康返回 null。 */
export async function readCircuit(
  kv: KVNamespace,
  providerId: number,
): Promise<{ at: number; reason: CircuitReason } | null> {
  const raw = await kv.get(circuitKey(providerId));
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const o = parsed as Record<string, unknown>;
      const at = typeof o.at === "number" ? o.at : Date.now();
      const reason = ["network", "timeout", "5xx", "429", "auth", "quota"].includes(String(o.reason))
        ? (o.reason as CircuitReason)
        : "5xx";
      return { at, reason };
    }
  } catch {
    // 值损坏按断路处理（TTL 自灭，无需清理）
  }
  return { at: Date.now(), reason: "5xx" };
}

/**
 * 断路器写：失败分类 → TTL 自动过期恢复（open 态标准语义，无需清理任务）。
 * O6（09-11-kv-ops-optimization）：写收敛——距上次**成功** put < OPEN_SUPPRESS_SECONDS →
 * 跳过（open 已是 open，TTL 自持）。并发风暴期 KV 写从 N/请求收敛到 1/10s，消解
 * 「单键 1 写/秒软限速」在故障期的叠加压力。抑制期内不同 reason 的 re-open 被跳过，
 * 首 reason 的 TTL 生效——当前四类 TTL 均 60s，无实际差异（TTL 差异化时需重审）。
 */
const OPEN_SUPPRESS_SECONDS = 10;
const lastOpenedAt = new Map<number, number>();

export async function openCircuit(
  kv: KVNamespace,
  providerId: number,
  reason: CircuitReason,
): Promise<void> {
  const last = lastOpenedAt.get(providerId);
  if (last !== undefined && Date.now() - last < OPEN_SUPPRESS_SECONDS * 1000) {
    return;
  }
  await kv.put(
    circuitKey(providerId),
    JSON.stringify({ at: Date.now(), reason }),
    { expirationTtl: CIRCUIT_TTL_SECONDS[reason] },
  );
  lastOpenedAt.set(providerId, Date.now());
}

/** 管理员手动重置断路器（Wave 5）：立即删除 KV 断路键并清除写抑制状态。 */
export async function resetCircuit(kv: KVNamespace, providerId: number): Promise<void> {
  await kv.delete(circuitKey(providerId));
  lastOpenedAt.delete(providerId);
}

/** 测试隔离：清空写抑制状态。 */
export function resetOpenSuppressionForTest(): void {
  lastOpenedAt.clear();
}

/** 按 priority 降序分桶（同优先级保持原顺序）。 */
function groupByPriorityDesc(candidates: RouteCandidate[]): RouteCandidate[][] {
  const buckets = new Map<number, RouteCandidate[]>();
  for (const c of candidates) {
    const p = c.priority ?? 0;
    const list = buckets.get(p);
    if (list) {
      list.push(c);
    } else {
      buckets.set(p, [c]);
    }
  }
  const sortedPriorities = [...buckets.keys()].sort((a, b) => b - a);
  return sortedPriorities.map((p) => buckets.get(p) ?? []);
}

/**
 * 优先级分层 + 亲和哈希选路（Wave 5）：
 * 按 priority 降序逐梯队查找，在最高可用梯队内先取 affinitySeed 落点，断路则顺延同梯队其余健康候选；
 * 整梯队全断路才降级到下一梯队；全部断路返回 null（调用方 502）。
 */
export async function pickHealthyProvider(
  candidates: RouteCandidate[],
  affinitySeed: number | string,
  isOpen: (providerId: number) => Promise<boolean>,
): Promise<RouteCandidate | null> {
  if (candidates.length === 1) {
    return atOrThrow(candidates, 0, "pickHealthyProvider");
  }
  const tiers = groupByPriorityDesc(candidates);
  for (const tier of tiers) {
    const primary = pickProvider(tier, affinitySeed);
    if (!(await isOpen(primary.providerId))) {
      return primary;
    }
    for (const c of tier) {
      if (c.providerId === primary.providerId) {
        continue;
      }
      if (!(await isOpen(c.providerId))) {
        return c;
      }
    }
  }
  return null;
}

/**
 * 构造首字节前多跳尝试计划（Wave 5，默认最多 3 跳）：
 * 按 priority 降序，从最高健康梯队的亲和落点开始，依次补齐同梯队及更低梯队的健康候选。
 */
export async function buildAttemptPlan(
  candidates: RouteCandidate[],
  affinitySeed: number | string,
  isOpen: (providerId: number) => Promise<boolean>,
  maxAttempts = 3,
): Promise<RouteCandidate[]> {
  const limit = Math.max(1, maxAttempts);
  const picked: RouteCandidate[] = [];
  const seen = new Set<number>();
  const tiers = groupByPriorityDesc(candidates);

  for (const tier of tiers) {
    if (picked.length >= limit) {
      break;
    }
    const primary = pickProvider(tier, affinitySeed);
    if (!seen.has(primary.providerId) && !(await isOpen(primary.providerId))) {
      picked.push(primary);
      seen.add(primary.providerId);
    }
    for (const c of tier) {
      if (picked.length >= limit) {
        break;
      }
      if (seen.has(c.providerId)) {
        continue;
      }
      if (!(await isOpen(c.providerId))) {
        picked.push(c);
        seen.add(c.providerId);
      }
    }
  }
  return picked;
}
