// GET /api/tokimeki/ws — 浏览器 WebSocket 代理（relay-only）。
//
// 浏览器从不接触 Session JWT；Worker 在握手时签发 Web-JWT 并注入
// `X-Tokimeki-Session`。代理会：
//   - 校验一次性 ticket cookie + Origin；
//   - 重新校验 invite（撤销/过期/allowWeb 在 60s ticket 窗口内也生效）；
//   - 删除客户端所有 `x-tokimeki-*` 内部头；
//   - 从 welcome/ice 文本帧剥离 TURN 凭据；二进制终端帧原样透传；
//   - passcodeRequired 时等待客户端首条 `{"type":"passcode","value":...}`，
//     再连接上游并注入 `X-Tokimeki-Passcode`。
import type { Context } from "hono";
import type { AppEnv } from "../../../types";
import { createDb } from "../../../db";
import {
  findActiveInviteById,
  consumeAttachTicket,
} from "../lib/invites";
import {
  readTokimekiJwtConfig,
  signSessionJwt,
  WEB_SESSION_JWT_TTL_SECONDS,
} from "../lib/jwt";
import { buildRelayWsUrl } from "../lib/relay-url";
import {
  ATTACH_COOKIE_NAME,
  readCookie,
  relayBaseUrl,
  sanitizeRelayText,
} from "./common";
import { buildUpstreamHeaders, type UpstreamTarget } from "./ws-headers";

const UNAUTHORIZED_CLOSE = 4001;
const INTERNAL_CLOSE = 4006;
export const POLICY_VIOLATION_CLOSE = 1008;
export const PASSCODE_GATE_TIMEOUT_MS = 15_000;
export const MAX_QUEUED_MESSAGES = 32;
export const MAX_QUEUED_BYTES = 64 * 1024;
const MAX_PASSCODE_LENGTH = 128;
const MIN_PASSCODE_LENGTH = 6;
const FRAME_TEXT_ENCODER = new TextEncoder();

function estimateFrameBytes(data: unknown): number {
  if (typeof data === "string") {
    return FRAME_TEXT_ENCODER.encode(data).byteLength;
  }
  if (data instanceof ArrayBuffer) {
    return data.byteLength;
  }
  if (ArrayBuffer.isView(data)) {
    return data.byteLength;
  }
  return 0;
}

type WebSocketPairLike = { 0: WebSocket; 1: WebSocket };

async function connectUpstream(
  target: UpstreamTarget,
  passcode: string | null,
  clientIp: string | null,
): Promise<WebSocket | Response> {
  // Workers `fetch` rejects ws:// URLs; an http(s) URL with
  // `Upgrade: websocket` performs the upstream handshake.
  const upstreamUrl = new URL(target.url);
  if (upstreamUrl.protocol === "wss:") {
    upstreamUrl.protocol = "https:";
  } else if (upstreamUrl.protocol === "ws:") {
    upstreamUrl.protocol = "http:";
  }
  const headers = buildUpstreamHeaders(target, passcode, clientIp);
  const response = await fetch(upstreamUrl, { method: "GET", headers, redirect: "manual" });
  const webSocket = (response as Response & { webSocket?: WebSocket }).webSocket;
  if (response.status !== 101 || webSocket === undefined) {
    return response;
  }
  webSocket.accept();
  return webSocket;
}

function closeWithError(ws: WebSocket, code: string, message: string, closeCode: number): void {
  try {
    ws.send(JSON.stringify({ v: 1, type: "error", code, message }));
  } catch {
    // Socket already gone.
  }
  try {
    ws.close(closeCode, code);
  } catch {
    // Already closed.
  }
}

async function toSendable(data: unknown): Promise<string | ArrayBuffer | Uint8Array | null> {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    return data.arrayBuffer();
  }
  return null;
}

function pipe(server: WebSocket, upstream: WebSocket): void {
  // `fetch`-created upstream WebSockets may deliver binary frames as Blob;
  // converting them is async, so a promise chain keeps frame order intact.
  let upstreamChain = Promise.resolve();
  let downstreamChain = Promise.resolve();

  server.addEventListener("message", (event) => {
    upstreamChain = upstreamChain.then(async () => {
      const data = await toSendable(event.data);
      if (data === null) return;
      try {
        upstream.send(data);
      } catch {
        // Upstream closed.
      }
    });
  });
  upstream.addEventListener("message", (event) => {
    downstreamChain = downstreamChain.then(async () => {
      const sendable = await toSendable(event.data);
      if (sendable === null) return;
      if (typeof sendable === "string") {
        const sanitized = sanitizeRelayText(sendable);
        if (sanitized === null) return;
        try {
          server.send(sanitized);
        } catch {
          // Client closed.
        }
        return;
      }
      try {
        server.send(sendable);
      } catch {
        // Client closed.
      }
    });
  });
  server.addEventListener("close", (event) => {
    try {
      upstream.close(event.code, event.reason);
    } catch {
      // Already closed.
    }
  });
  upstream.addEventListener("close", (event) => {
    try {
      server.close(event.code, event.reason);
    } catch {
      // Already closed.
    }
  });
  server.addEventListener("error", () => {
    try {
      upstream.close(INTERNAL_CLOSE, "proxy client error");
    } catch {
      // Already closed.
    }
  });
  upstream.addEventListener("error", () => {
    try {
      server.close(INTERNAL_CLOSE, "proxy upstream error");
    } catch {
      // Already closed.
    }
  });
}

function parsePasscodeMessage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const message = parsed as Record<string, unknown>;
  if (message.type !== "passcode" || typeof message.value !== "string") return null;
  const value = message.value;
  if (value.length < MIN_PASSCODE_LENGTH || value.length > MAX_PASSCODE_LENGTH) return null;
  return value;
}

export async function wsHandler(c: Context<AppEnv>): Promise<Response> {
  const requestUrl = new URL(c.req.url);
  // Trust only the edge-set header. A client-supplied x-real-ip is never read.
  const clientIp = c.req.header("cf-connecting-ip") ?? null;
  const requestOrigin = c.req.header("origin");
  if (requestOrigin === undefined || requestOrigin !== requestUrl.origin) {
    return c.json({ error: { message: "Forbidden" } }, 403);
  }
  const ticket = readCookie(c.req.header("cookie"), ATTACH_COOKIE_NAME);
  if (ticket === null) {
    return c.json({ error: { message: "Unauthorized" } }, 401);
  }

  const relayUrl = relayBaseUrl(c.env);
  if (relayUrl === null) {
    return c.json({ error: { message: "relay_not_configured" } }, 503);
  }
  const config = readTokimekiJwtConfig(c.env);
  if (config === null) {
    return c.json({ error: { message: "Tokimeki is not configured" } }, 503);
  }

  const db = createDb(c.env);
  const inviteId = await consumeAttachTicket(db, ticket);
  if (inviteId === null) {
    return c.json({ error: { message: "Unauthorized" } }, 401);
  }
  const invite = await findActiveInviteById(db, inviteId);
  if (invite === null) {
    return c.json({ error: { message: "Unauthorized" } }, 401);
  }
  if (!invite.allowWeb) {
    return c.json({ error: { message: "Forbidden" } }, 403);
  }

  const mode = invite.mode === "listener" ? "listener" : "viewer";
  let sessionJwt: string;
  try {
    const signed = await signSessionJwt(config, {
      sub: String(invite.createdBy ?? "anon"),
      namespace: invite.namespace,
      session: invite.session,
      scope: mode === "listener" ? "listen web" : "attach web",
      ttlSeconds: WEB_SESSION_JWT_TTL_SECONDS,
    });
    sessionJwt = signed.token;
  } catch {
    return c.json({ error: { message: "Failed to sign session token" } }, 500);
  }
  const target: UpstreamTarget = {
    url: buildRelayWsUrl(relayUrl, invite.session),
    sessionJwt,
    listener: mode === "listener",
  };
  c.header("Cache-Control", "no-store");

  // A viewer that learned from `passcode_required` retries with `?gate=1`
  // even when the invite flag was false (e.g. an anonymous host configured
  // TOKIMEKI_PASSCODE). The relay remains the enforcement point.
  const gateRequested = new URL(c.req.url).searchParams.get("gate") === "1";
  if (!invite.passcodeRequired && !gateRequested) {
    let upstream: WebSocket | Response;
    try {
      upstream = await connectUpstream(target, null, clientIp);
    } catch {
      return c.json({ error: { message: "relay_unavailable" } }, 502);
    }
    if (upstream instanceof Response) {
      const status = upstream.status === 401 ? 401 : upstream.status === 503 ? 503 : 502;
      return c.json({ error: { message: "relay_unavailable" } }, status);
    }
    const pair = new WebSocketPair() as unknown as WebSocketPairLike;
    const client = pair[0];
    const server = pair[1];
    server.accept();
    pipe(server, upstream);
    return new Response(null, { status: 101, webSocket: client });
  }

  // Passcode gate: accept the browser socket first, consume exactly one
  // `passcode` text message (with timeout & bounded pre-handshake queue),
  // then open the upstream connection.
  const pair = new WebSocketPair() as unknown as WebSocketPairLike;
  const client = pair[0];
  const server = pair[1];
  server.accept();
  attachPasscodeGate(server, (passcode) => connectUpstream(target, passcode, clientIp));
  void c;
  return new Response(null, { status: 101, webSocket: client });
}

export interface PasscodeGateOptions {
  timeoutMs?: number;
  maxQueuedMessages?: number;
  maxQueuedBytes?: number;
}

/**
 * 浏览器 WebSocket passcode 握手门禁（Phase 2 加固）：
 * - 首个 `passcode` 帧必须在 `timeoutMs`（默认 15s）内到达，否则发 `passcode_timeout` 并关闭；
 * - 等待上游建链期间的预缓冲队列受条数（默认 32）与字节数（默认 64 KiB）双上限保护，超限以 1008 关闭；
 * - 客户端在握手期间提前关闭/出错时立即清理定时器和缓冲队列，并在上游晚到时关闭上游 socket。
 */
export function attachPasscodeGate(
  server: WebSocket,
  connect: (passcode: string) => Promise<WebSocket | Response>,
  options?: PasscodeGateOptions,
): void {
  const timeoutMs = options?.timeoutMs ?? PASSCODE_GATE_TIMEOUT_MS;
  const maxMessages = options?.maxQueuedMessages ?? MAX_QUEUED_MESSAGES;
  const maxBytes = options?.maxQueuedBytes ?? MAX_QUEUED_BYTES;

  const queued: unknown[] = [];
  let queuedBytes = 0;
  let closed = false;
  let gatewayStarted = false;
  let firstMessageSeen = false;

  const cleanupGate = (): void => {
    clearTimeout(gateTimer);
    server.removeEventListener("message", queueMessages);
    server.removeEventListener("message", onFirstMessage);
    server.removeEventListener("close", onEarlyClose);
    server.removeEventListener("error", onEarlyClose);
  };

  const onEarlyClose = (): void => {
    if (closed || gatewayStarted) return;
    closed = true;
    cleanupGate();
    queued.length = 0;
    queuedBytes = 0;
  };

  const queueMessages = (event: MessageEvent): void => {
    if (gatewayStarted || closed) return;
    if (!firstMessageSeen) {
      // The first frame is the gate: a passcode frame is consumed, a protocol
      // frame is rejected by startGateway.
      firstMessageSeen = true;
      return;
    }
    const frameBytes = estimateFrameBytes(event.data);
    if (queued.length + 1 > maxMessages || queuedBytes + frameBytes > maxBytes) {
      closed = true;
      cleanupGate();
      queued.length = 0;
      queuedBytes = 0;
      closeWithError(
        server,
        "queue_overflow",
        "too many queued frames before handshake",
        POLICY_VIOLATION_CLOSE,
      );
      return;
    }
    queued.push(event.data);
    queuedBytes += frameBytes;
  };

  const startGateway = async (raw: unknown): Promise<void> => {
    clearTimeout(gateTimer);
    if (closed) return;
    const passcode = parsePasscodeMessage(raw);
    if (passcode === null) {
      closed = true;
      cleanupGate();
      queued.length = 0;
      queuedBytes = 0;
      closeWithError(server, "passcode_required", "a passcode is required", UNAUTHORIZED_CLOSE);
      return;
    }
    let upstream: WebSocket | Response;
    try {
      upstream = await connect(passcode);
    } catch {
      if (closed) return;
      closed = true;
      cleanupGate();
      queued.length = 0;
      queuedBytes = 0;
      closeWithError(server, "transport_failed", "relay is unavailable", INTERNAL_CLOSE);
      return;
    }
    if (upstream instanceof Response) {
      if (closed) return;
      closed = true;
      cleanupGate();
      queued.length = 0;
      queuedBytes = 0;
      closeWithError(server, "transport_failed", "relay is unavailable", INTERNAL_CLOSE);
      return;
    }
    if (closed) {
      try {
        upstream.close(1000, "client_gone");
      } catch {
        // Ignore close error on late upstream.
      }
      return;
    }
    gatewayStarted = true;
    cleanupGate();
    pipe(server, upstream);
    for (const message of queued.splice(0)) {
      const data = await toSendable(message);
      if (data === null) continue;
      try {
        upstream.send(data);
      } catch {
        break;
      }
    }
    queuedBytes = 0;
  };

  const onFirstMessage = (event: MessageEvent): void => {
    void startGateway(event.data);
  };

  const gateTimer = setTimeout(() => {
    if (firstMessageSeen || closed) return;
    closed = true;
    cleanupGate();
    queued.length = 0;
    queuedBytes = 0;
    closeWithError(
      server,
      "passcode_timeout",
      "passcode handshake timed out",
      UNAUTHORIZED_CLOSE,
    );
  }, timeoutMs);

  server.addEventListener("close", onEarlyClose);
  server.addEventListener("error", onEarlyClose);
  server.addEventListener("message", queueMessages);
  server.addEventListener("message", onFirstMessage, { once: true });
}
