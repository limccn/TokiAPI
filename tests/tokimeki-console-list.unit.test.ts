// /meki console list helpers: client-side pagination and status filters.
import { describe, expect, it } from "vitest";
import type {
  InviteSummaryOutput,
  TokimekiTokenRecord,
} from "../src/routes/tokimeki/types";
import {
  CONSOLE_PAGE_SIZE,
  filterInvitesByStatus,
  filterTokensByStatus,
  paginate,
} from "../app/modules/tokimeki/lib/console-list";
import { tokenStatus } from "../app/modules/tokimeki/lib/token-status";

function invite(status: InviteSummaryOutput["status"], id: number): InviteSummaryOutput {
  return {
    id,
    session: `c6a2.session-${id}`,
    mode: "viewer",
    allowWeb: true,
    passcodeRequired: false,
    createdAt: "2026-11-27T00:00:00.000Z",
    expiresAt: "2026-11-28T00:00:00.000Z",
    status,
  };
}

function token(expiresAt: string, id: number): TokimekiTokenRecord {
  return {
    id,
    name: `token-${id}`,
    jti: `jti-${id}`,
    kid: "kid",
    namespace: "c6a2",
    createdAt: "2026-11-27T00:00:00.000Z",
    expiresAt,
  };
}

describe("paginate", () => {
  const items = [0, 1, 2, 3, 4, 5, 6, 7, 8];

  it("defaults to 8 cards per page", () => {
    expect(CONSOLE_PAGE_SIZE).toBe(8);
  });

  it("returns an empty slice for an empty list", () => {
    expect(paginate([], 0)).toEqual({ pageItems: [], safePage: 0, maxPage: 0 });
  });

  it("keeps a list that fits on one page", () => {
    const eight = items.slice(0, 8);
    expect(paginate(eight, 0)).toEqual({ pageItems: eight, safePage: 0, maxPage: 0 });
  });

  it("splits a ninth card onto the next page", () => {
    expect(paginate(items, 0)).toEqual({ pageItems: items.slice(0, 8), safePage: 0, maxPage: 1 });
    expect(paginate(items, 1)).toEqual({ pageItems: items.slice(8), safePage: 1, maxPage: 1 });
  });

  it("clamps out-of-range pages (list shrink / stale page state)", () => {
    expect(paginate(items, 5)).toEqual({ pageItems: [8], safePage: 1, maxPage: 1 });
    expect(paginate(items, -1)).toEqual({
      pageItems: items.slice(0, 8),
      safePage: 0,
      maxPage: 1,
    });
  });

  it("honours a custom page size", () => {
    expect(paginate(items, 1, 4)).toEqual({
      pageItems: [4, 5, 6, 7],
      safePage: 1,
      maxPage: 2,
    });
  });

  it("treats a non-positive page size as one item per page", () => {
    expect(paginate([0, 1], 0, 0)).toEqual({ pageItems: [0], safePage: 0, maxPage: 1 });
  });
});

describe("filterInvitesByStatus", () => {
  const rows = [
    invite("active", 1),
    invite("revoked", 2),
    invite("expired", 3),
    invite("active", 4),
  ];

  it("keeps only the requested status", () => {
    expect(filterInvitesByStatus(rows, "active").map((row) => row.id)).toEqual([1, 4]);
    expect(filterInvitesByStatus(rows, "revoked").map((row) => row.id)).toEqual([2]);
    expect(filterInvitesByStatus(rows, "expired").map((row) => row.id)).toEqual([3]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(filterInvitesByStatus([], "active")).toEqual([]);
  });
});

describe("tokenStatus", () => {
  const now = Date.parse("2026-12-02T12:00:00.000Z");

  it("is active before expiry", () => {
    expect(tokenStatus(token("2026-12-02T12:00:01.000Z", 1), now)).toBe("active");
  });

  it("is expired at the expiry instant", () => {
    expect(tokenStatus(token("2026-12-02T12:00:00.000Z", 1), now)).toBe("expired");
  });

  it("is expired after expiry", () => {
    expect(tokenStatus(token("2026-12-02T11:59:59.000Z", 1), now)).toBe("expired");
  });

  it("treats an unparseable expiry as expired", () => {
    expect(tokenStatus({ ...token("2026-12-03T00:00:00.000Z", 1), expiresAt: "not-a-date" }, now)).toBe(
      "expired",
    );
  });
});

describe("filterTokensByStatus", () => {
  const now = Date.parse("2026-12-02T12:00:00.000Z");
  const rows = [
    token("2026-12-03T00:00:00.000Z", 1),
    token("2026-12-02T12:00:00.000Z", 2),
    token("2026-12-01T00:00:00.000Z", 3),
  ];

  it("separates active and expired tokens at the boundary", () => {
    expect(filterTokensByStatus(rows, "active", now).map((row) => row.id)).toEqual([1]);
    expect(filterTokensByStatus(rows, "expired", now).map((row) => row.id)).toEqual([2, 3]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(filterTokensByStatus([], "active", now)).toEqual([]);
  });
});
