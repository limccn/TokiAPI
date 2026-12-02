// Host JWT status. There is no revocation list: a token is valid until it expires.
import type { TokimekiTokenRecord } from "../types";

export type TokenStatus = "active" | "expired";

/**
 * `expiresAt === now` counts as expired (same boundary as the overview counters).
 * An unparseable timestamp is treated as expired (fail-closed).
 */
export function tokenStatus(
  record: TokimekiTokenRecord,
  now: number = Date.now(),
): TokenStatus {
  const expiresAt = new Date(record.expiresAt).getTime();
  return Number.isFinite(expiresAt) && expiresAt > now ? "active" : "expired";
}
