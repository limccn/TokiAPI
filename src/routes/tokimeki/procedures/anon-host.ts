// POST /api/tokimeki/anon-host — 公开：一次返回匿名 Host JWT + namespace/session + invite URL。
//
// namespace/slug 完全由服务端生成（4 位 namespace + 双词 slug），不读用户表、不写 tokimeki_tokens；
// invite 的 created_by 为 NULL。TTL 由 TOKIMEKI_ANON_HOST_TTL_SECONDS 控制（默认 24h）。
import type { Context } from "hono";
import type { AppEnv } from "../../../types";
import { createDb } from "../../../db";
import { platformBaseUrl } from "../../../lib/domains";
import { generateReadableCode } from "../../../lib/namespace";
import { generateWordSlug } from "../../../lib/word-slug";
import {
  buildInviteShareUrls,
  createInvite,
  DEFAULT_INVITE_TTL_SECONDS,
} from "../lib/invites";
import {
  parseAnonHostTtl,
  readTokimekiJwtConfig,
  signHostJwt,
} from "../lib/jwt";
import { anonHostInputSchema } from "../types";

export async function anonHostHandler(c: Context<AppEnv>): Promise<Response> {
  const logger = c.get("logger");
  const config = readTokimekiJwtConfig(c.env);
  if (config === null) {
    return c.json({ error: { message: "Tokimeki is not configured" } }, 503);
  }

  // Body 可选（兼容既有“无 body”调用）：空 body / 畸形 JSON 都退化为缺省值；
  // 只有正文不是对象或字段类型错误才算 400。passcode 明文不走服务端（relay 是强制点）。
  const rawBody = await c.req.json().catch(() => null);
  const parsed = anonHostInputSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return c.json({ error: { message: "Invalid request body" } }, 400);
  }
  const { passcodeRequired } = parsed.data;

  const namespace = generateReadableCode(4);
  const slug = generateWordSlug();
  const session = `${namespace}.${slug}`;
  const ttlSeconds = parseAnonHostTtl(c.env.TOKIMEKI_ANON_HOST_TTL_SECONDS);
  const sub = `anon:${generateReadableCode(12)}`;
  const jti = crypto.randomUUID();
  const signed = await signHostJwt(config, {
    sub,
    namespace,
    jti,
    ttlSeconds,
  });

  const origin = platformBaseUrl(c.env, new URL(c.req.url).origin);
  const invite = await createInvite({
    db: createDb(c.env),
    origin,
    createdBy: null,
    namespace,
    session,
    mode: "viewer",
    allowWeb: true,
    passcodeRequired,
    ttlSeconds: DEFAULT_INVITE_TTL_SECONDS,
  });

  // Never log the token, invite URL, or code.
  logger.info("tokimeki_anon_host_created", {
    namespace,
    session,
    passcodeRequired,
    inviteRowId: invite.row.id,
    expiresAt: signed.expiresAt,
  });

  const share = buildInviteShareUrls(origin, invite.code);
  c.header("Cache-Control", "no-store");
  return c.json({
    success: true as const,
    token: signed.token,
    namespace,
    session,
    // inviteUrl is kept for pre-0.1.12 clients; webUrl/attachPageUrl are the
    // 0.1.12 share contract.
    inviteUrl: invite.url,
    webUrl: share.webUrl,
    attachPageUrl: share.attachPageUrl,
    expiresAt: new Date(signed.expiresAt * 1000).toISOString(),
  });
}
