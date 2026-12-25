// Overview counters for /meki. Kept pure so the active/total semantics are testable.
import type { InviteSummaryOutput, TokimekiTokenRecord } from "../types";
import { tokenStatus } from "./token-status";

export interface OverviewCounts {
  readonly total: number;
  readonly active: number;
}

/** Invites are rows (links); each row counts once. Active = server-computed status. */
export function countInvites(items: readonly InviteSummaryOutput[]): OverviewCounts {
  return {
    total: items.length,
    active: items.filter((item) => item.status === "active").length,
  };
}

/** Tokens are active until expiresAt. `now` is injectable for unit tests. */
export function countTokens(
  items: readonly TokimekiTokenRecord[],
  now: number = Date.now(),
): OverviewCounts {
  return {
    total: items.length,
    active: items.filter((item) => tokenStatus(item, now) === "active").length,
  };
}
