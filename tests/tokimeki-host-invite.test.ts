// POST /api/tokimeki/host/invite：Host JWT 认证的分享 invite（0.1.12 CLI）。
import { env } from "cloudflare:test";
import { desc } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDb } from "../src/db";
import { tokimekiInvites } from "../src/db/schema";
import { authRateLimitBucket } from "../src/middleware/auth-rate-limit";
import {
  readTokimekiJwtConfig,
  signHostJwt,
  signSessionJwt,
} from "../src/routes/tokimeki/lib/jwt";
import { applyMigrations, selfFetch, withSwitch } from "./helpers";

let privateJwkJson = "";

beforeAll(async () => {
  await applyMigrations();
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  if (!("privateKey" in pair)) throw new Error("expected key pair");
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (privateJwk instanceof ArrayBuffer) throw new Error("expected JWK export");
  privateJwkJson = JSON.stringify({ ...privateJwk, kid: "test-kid" });
});

function withTokimeki<T>(fn: () => Promise<T>): Promise<T> {
  return withSwitch("TOKIMEKI_JWT_PRIVATE_JWK", privateJwkJson, fn);
}

interface HostJwtFixture {
  readonly token: string;
  readonly namespace: string;
  readonly session: string;
}

async function issueHostJwt(): Promise<HostJwtFixture> {
  const res = await selfFetch("http://localhost/api/tokimeki/anon-host", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    token: string;
    namespace: string;
    session: string;
  };
  return body;
}

function hostInvite(
  token: string | null,
  body: unknown = {},
  ip?: string,
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token !== null) headers["X-Tokimeki-Token"] = token;
  if (ip !== undefined) headers["cf-connecting-ip"] = ip;
  return selfFetch("http://localhost/api/tokimeki/host/invite", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/tokimeki/host/invite", () => {
  it("creates a viewer invite from a valid Host JWT", async () => {
    await withTokimeki(async () => {
      const host = await issueHostJwt();
      const before = (await createDb(env).select().from(tokimekiInvites)).length;
      const res = await hostInvite(host.token, {
        session: host.session,
        mode: "viewer",
        allowWeb: true,
        passcodeRequired: true,
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as {
        success: boolean;
        webUrl: string;
        attachPageUrl: string;
        expiresAt: string;
      };
      expect(body.success).toBe(true);
      expect(body.webUrl).toMatch(
        /^http:\/\/localhost:5173\/#t-[2356789abcdefghjkmnpqrstuvwxyz]{16}$/u,
      );
      expect(body.attachPageUrl).toMatch(
        /^http:\/\/localhost:5173\/tokimeki\/attach#t-[2356789abcdefghjkmnpqrstuvwxyz]{16}$/u,
      );
      expect(new Date(body.expiresAt).toISOString()).toBe(body.expiresAt);
      expect(body).not.toHaveProperty("token");
      expect(body).not.toHaveProperty("code");

      const db = createDb(env);
      const rows = await db
        .select()
        .from(tokimekiInvites)
        .orderBy(desc(tokimekiInvites.id))
        .limit(1);
      const invite = rows[0];
      expect((await db.select().from(tokimekiInvites)).length).toBe(before + 1);
      expect(invite).toMatchObject({
        createdBy: null,
        namespace: host.namespace,
        session: host.session,
        mode: "viewer",
        allowWeb: true,
        passcodeRequired: true,
      });
      const code = body.webUrl.split("#t-")[1] ?? "";
      expect(invite?.codeHash).not.toBe(code);

      const attach = await selfFetch("http://localhost/api/tokimeki/attach/cli", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      expect(attach.status).toBe(200);
      expect((await attach.json()) as { session: string }).toMatchObject({
        session: host.session,
      });
    });
  });

  it("supports Authorization: Bearer and listener mode", async () => {
    await withTokimeki(async () => {
      const host = await issueHostJwt();
      const res = await selfFetch("http://localhost/api/tokimeki/host/invite", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${host.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ session: host.session, mode: "listener" }),
      });
      expect(res.status).toBe(200);
      const row = (
        await createDb(env)
          .select()
          .from(tokimekiInvites)
          .orderBy(desc(tokimekiInvites.id))
          .limit(1)
      )[0];
      expect(row?.mode).toBe("listener");
    });
  });

  it("rejects missing, malformed, expired, and wrong-key Host JWTs", async () => {
    await withTokimeki(async () => {
      const host = await issueHostJwt();
      for (const token of [null, "", "not-a-jwt", `${host.token}x`]) {
        expect((await hostInvite(token, { session: host.session })).status).toBe(401);
      }

      const config = readTokimekiJwtConfig(env);
      expect(config).not.toBeNull();
      if (config === null) return;
      const expired = await signHostJwt(config, {
        sub: "anon:expired",
        namespace: host.namespace,
        jti: crypto.randomUUID(),
        ttlSeconds: 60,
        nowSeconds: Math.floor(Date.now() / 1000) - 7200,
      });
      expect((await hostInvite(expired.token, { session: host.session })).status).toBe(401);

      const sessionJwt = await signSessionJwt(config, {
        sub: "1",
        namespace: host.namespace,
        session: host.session,
        scope: "attach",
        ttlSeconds: 300,
      });
      expect((await hostInvite(sessionJwt.token, { session: host.session })).status).toBe(401);

      const otherPair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"],
      );
      if (!("privateKey" in otherPair)) throw new Error("expected key pair");
      const otherJwk = await crypto.subtle.exportKey("jwk", otherPair.privateKey);
      if (otherJwk instanceof ArrayBuffer) throw new Error("expected JWK export");
      const otherConfig = { ...config, privateJwk: { ...otherJwk, kid: "test-kid" } };
      const wrongKey = await signHostJwt(otherConfig, {
        sub: "anon:wrong",
        namespace: host.namespace,
        jti: crypto.randomUUID(),
      });
      expect((await hostInvite(wrongKey.token, { session: host.session })).status).toBe(401);
    });
  });

  it("rejects a session outside the JWT namespace", async () => {
    await withTokimeki(async () => {
      const host = await issueHostJwt();
      const res = await hostInvite(host.token, { session: "other.session" });
      expect(res.status).toBe(403);
    });
  });

  it("rejects invalid bodies without creating an invite", async () => {
    await withTokimeki(async () => {
      const host = await issueHostJwt();
      const db = createDb(env);
      const before = (await db.select().from(tokimekiInvites)).length;
      for (const body of [
        {},
        { session: "" },
        { session: "bad session" },
        { session: host.session, mode: "invalid" },
        { session: host.session, ttlSeconds: 10 },
        { session: host.session, allowWeb: "yes" },
      ]) {
        expect((await hostInvite(host.token, body)).status).toBe(400);
      }
      expect((await db.select().from(tokimekiInvites)).length).toBe(before);
    });
  });

  it("returns 503 when TokiAPI is not configured", async () => {
    const res = await hostInvite("any-token", { session: "abcde.demo" });
    expect(res.status).toBe(503);
  });

  it("maps the endpoint to the tokimeki-anon rate-limit bucket", () => {
    expect(authRateLimitBucket("/api/tokimeki/host/invite")).toBe("tokimeki-anon");
  });

  it("is actually behind the per-IP rate limiter", async () => {
    await withTokimeki(async () => {
      const ip = "203.0.113.77";
      const statuses: number[] = [];
      for (let i = 0; i < 15; i += 1) {
        statuses.push((await hostInvite("bad-token", {}, ip)).status);
      }
      expect(statuses.slice(0, 10)).not.toContain(429);
      expect(statuses.indexOf(429)).toBeGreaterThanOrEqual(10);
      const limited = await hostInvite("bad-token", {}, ip);
      if (limited.status === 429) {
        expect(limited.headers.get("retry-after")).toBe("60");
      }
    });
  });

  it("never logs the Host JWT, invite URL, or code", async () => {
    await withTokimeki(async () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        const host = await issueHostJwt();
        const res = await hostInvite(host.token, { session: host.session });
        const body = (await res.json()) as { webUrl: string };
        const code = body.webUrl.split("#t-")[1] ?? "";
        const logged = spy.mock.calls.map((call) => String(call[0])).join("\n");
        expect(logged).toContain("tokimeki_host_invite_created");
        expect(logged).not.toContain(host.token);
        expect(logged).not.toContain(body.webUrl);
        expect(logged).not.toContain(code);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
