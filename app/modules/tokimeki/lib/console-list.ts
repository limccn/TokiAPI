// Client-side pagination and status filters for the /meki console card lists.
// The list endpoints return the full (invites: capped at 50) collection, so the
// console slices and filters in memory — same approach as /users invite codes.
import type { InviteSummaryOutput, TokimekiTokenRecord } from "../types";
import { tokenStatus, type TokenStatus } from "./token-status";

/** Card lists show 8 per page (4 rows of 2 on sm+, 8 rows on mobile). */
export const CONSOLE_PAGE_SIZE = 8;

export interface PageSlice<T> {
  readonly pageItems: readonly T[];
  /** Clamped page index (0-based, same as the page state). */
  readonly safePage: number;
  readonly maxPage: number;
}

/**
 * Slice one page and clamp out-of-range indexes. Clamping keeps the view on the
 * last page when the filtered list shrinks (revoke / expiry / filter change).
 */
export function paginate<T>(
  items: readonly T[],
  page: number,
  pageSize: number = CONSOLE_PAGE_SIZE,
): PageSlice<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const maxPage = Math.max(0, Math.ceil(items.length / size) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const start = safePage * size;
  return {
    pageItems: items.slice(start, start + size),
    safePage,
    maxPage,
  };
}

export type InviteStatusFilter = InviteSummaryOutput["status"];

/** Sessions use the server-computed status so the filter and the badge agree. */
export function filterInvitesByStatus(
  items: readonly InviteSummaryOutput[],
  status: InviteStatusFilter,
): InviteSummaryOutput[] {
  return items.filter((item) => item.status === status);
}

/** Tokens only have active/expired; expiry is derived from `expiresAt`. */
export function filterTokensByStatus(
  items: readonly TokimekiTokenRecord[],
  status: TokenStatus,
  now: number = Date.now(),
): TokimekiTokenRecord[] {
  return items.filter((item) => tokenStatus(item, now) === status);
}
