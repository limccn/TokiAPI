// POST /api/tokimeki/host/invite — Host JWT 认证的分享 invite（0.1.12 CLI）。
//
// 与 anon-host 的差异：调用方已经持有 Host JWT（登录用户或匿名 Host），
// 这里只签发 viewer invite。Host JWT 在 TokiAPI 本地离线验签，不查会话、
// 不写 tokens 表。响应只含能力 URL 与 expiresAt，绝不返回 token/code。
import type { Context } from "hono";
import type { AppEnv } from "../../../types";
import { createDb } from "../../../db";
import { platformBaseUrl } from "../../../lib/domains";
import { buildInviteShareUrls, createInvite } from "../lib/invites";
import { readTokimekiJwtConfig, verifyHostJwt } from "../lib/jwt";
import { hostInviteInputSchema } from "../types";

function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer +(.+)$/iu.exec(header.trim());
  return match?.[1] ?? null;
}

export async function hostInviteHandler(c: Context<AppEnv>): Promise<Response> {
  const config = readTokimekiJwtConfig(c.env);
  if (config === null) {
    return c.json({ error: { message: "Tokimeki is not configured" } }, 503);
  }

  const hostToken =
    c.req.header("x-tokimeki-token") ?? bearerToken(c.req.header("authorization"));
  if (hostToken === undefined || hostToken === null || hostToken.length === 0) {
    return c.json({ error: { message: "Unauthorized" } }, 401);
  }
  const claims = await verifyHostJwt(config, hostToken);
  if (claims === null) {
    return c.json({ error: { message: "Unauthorized" } }, 401);
  }

  const rawBody = await c.req.json().catch(() => null);
  const parsed = hostInviteInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: { message: "Invalid request body" } }, 400);
  }
  const body = parsed.data;
  if (!body.session.startsWith(`${claims.namespace}.`)) {
    return c.json({ error: { message: "Forbidden" } }, 403);
  }

  const origin = platformBaseUrl(c.env, new URL(c.req.url).origin);
  // The invite must not outlive the Host JWT that authorized it.
  const remaining = claims.expiresAt - Math.floor(Date.now() / 1000);
  const ttlSeconds = Math.min(body.ttlSeconds, Math.max(60, remaining));
  const invite = await createInvite({
    db: createDb(c.env),
    origin,
    // Invites created through a Host JWT are capability rows; owner listing is
    // not part of this API and the JWT does not prove the user still exists.
    createdBy: null,
    namespace: claims.namespace,
    session: body.session,
    mode: body.mode,
    allowWeb: body.allowWeb,
    passcodeRequired: body.passcodeRequired,
    ttlSeconds,
  });
  const urls = buildInviteShareUrls(origin, invite.code);

  // Never log the Host JWT, invite URL, or code.
  c.get("logger").info("tokimeki_host_invite_created", {
    namespace: claims.namespace,
    session: body.session,
    mode: body.mode,
    passcodeRequired: body.passcodeRequired,
    inviteRowId: invite.row.id,
    expiresAt: invite.row.expiresAt.toISOString(),
  });

  c.header("Cache-Control", "no-store");
  return c.json({
    success: true as const,
    webUrl: urls.webUrl,
    attachPageUrl: urls.attachPageUrl,
    expiresAt: invite.row.expiresAt.toISOString(),
  });
}
