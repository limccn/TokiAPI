// /meki overview counters: invite rows and token expiry.
import { describe, expect, it } from "vitest";
import type {
  InviteSummaryOutput,
  TokimekiTokenRecord,
} from "../src/routes/tokimeki/types";
import {
  countInvites,
  countTokens,
} from "../app/modules/tokimeki/lib/overview-stats";

function invite(status: InviteSummaryOutput["status"], id = 1): InviteSummaryOutput {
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

function token(expiresAt: string, id = 1): TokimekiTokenRecord {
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

describe("countInvites", () => {
  it("counts rows and active rows", () => {
    expect(countInvites([invite("active", 1), invite("expired", 2), invite("active", 3)])).toEqual(
      { total: 3, active: 2 },
    );
  });

  it("returns zeros for an empty list", () => {
    expect(countInvites([])).toEqual({ total: 0, active: 0 });
  });
});

describe("countTokens", () => {
  const now = Date.parse("2026-11-27T12:00:00.000Z");

  it("counts tokens whose expiresAt is in the future", () => {
    expect(
      countTokens(
        [
          token("2026-11-28T00:00:00.000Z", 1),
          token("2026-11-27T00:00:00.000Z", 2),
          token("2026-12-01T00:00:00.000Z", 3),
        ],
        now,
      ),
    ).toEqual({ total: 3, active: 2 });
  });

  it("returns zeros for an empty list", () => {
    expect(countTokens([], now)).toEqual({ total: 0, active: 0 });
  });
});
