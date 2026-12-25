// Tokimeki WS passcode gate 加固单测（Phase 2：握手超时、队列条数/字节上限、提前关闭清理）。
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachPasscodeGate,
  MAX_QUEUED_BYTES,
  MAX_QUEUED_MESSAGES,
  PASSCODE_GATE_TIMEOUT_MS,
  POLICY_VIOLATION_CLOSE,
} from "../src/routes/tokimeki/public/ws";
import { sanitizeRelayText } from "../src/routes/tokimeki/public/common";

type Listener = (event: unknown) => void;

interface MockSocket {
  ws: WebSocket;
  sent: Array<string | ArrayBuffer | ArrayBufferView>;
  closed: Array<{ code: number | undefined; reason: string | undefined }>;
  emit: (type: string, event?: unknown) => void;
}

function createMockSocket(): MockSocket {
  const listeners = new Map<string, Array<{ fn: Listener; once: boolean }>>();
  const sent: Array<string | ArrayBuffer | ArrayBufferView> = [];
  const closed: Array<{ code: number | undefined; reason: string | undefined }> = [];

  const ws = {
    addEventListener(type: string, fn: Listener, opts?: { once?: boolean }) {
      const list = listeners.get(type) ?? [];
      list.push({ fn, once: opts?.once === true });
      listeners.set(type, list);
    },
    removeEventListener(type: string, fn: Listener) {
      const list = listeners.get(type);
      if (!list) return;
      listeners.set(
        type,
        list.filter((entry) => entry.fn !== fn),
      );
    },
    send(data: string | ArrayBuffer | ArrayBufferView) {
      sent.push(data);
    },
    close(code?: number, reason?: string) {
      closed.push({ code, reason });
    },
  } as unknown as WebSocket;

  const emit = (type: string, event: unknown = {}) => {
    const list = [...(listeners.get(type) ?? [])];
    for (const entry of list) {
      if (entry.once) {
        const current = listeners.get(type) ?? [];
        listeners.set(
          type,
          current.filter((item) => item !== entry),
        );
      }
      entry.fn(event);
    }
  };

  return { ws, sent, closed, emit };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("attachPasscodeGate（Phase 2 安全边界）", () => {
  it("首个 passcode 帧超 PASSCODE_GATE_TIMEOUT_MS 未到达 → 发送 passcode_timeout 并关闭", () => {
    vi.useFakeTimers();
    const server = createMockSocket();
    const connect = vi.fn();

    attachPasscodeGate(server.ws, connect);
    vi.advanceTimersByTime(PASSCODE_GATE_TIMEOUT_MS);

    expect(connect).not.toHaveBeenCalled();
    expect(server.sent).toHaveLength(1);
    expect(JSON.parse(String(server.sent[0]))).toMatchObject({
      type: "error",
      code: "passcode_timeout",
    });
    expect(server.closed[0]).toEqual({ code: 4001, reason: "passcode_timeout" });
  });

  it("上游建链期间预缓冲队列超过 MAX_QUEUED_MESSAGES → 1008 queue_overflow", () => {
    const server = createMockSocket();
    const connect = vi.fn(() => new Promise<WebSocket>(() => {})); // 永不 resolve

    attachPasscodeGate(server.ws, connect);
    server.emit("message", { data: JSON.stringify({ type: "passcode", value: "123456" }) });

    for (let i = 0; i < MAX_QUEUED_MESSAGES; i += 1) {
      server.emit("message", { data: `msg-${i}` });
    }
    expect(server.closed).toHaveLength(0);

    // 第 MAX_QUEUED_MESSAGES + 1 条立即触发超限关闭
    server.emit("message", { data: "overflow" });
    expect(server.closed[0]).toEqual({ code: POLICY_VIOLATION_CLOSE, reason: "queue_overflow" });
    expect(JSON.parse(String(server.sent[0]))).toMatchObject({
      type: "error",
      code: "queue_overflow",
    });
  });

  it("上游建链期间预缓冲字节超过 MAX_QUEUED_BYTES → 1008 queue_overflow", () => {
    const server = createMockSocket();
    const connect = vi.fn(() => new Promise<WebSocket>(() => {}));

    attachPasscodeGate(server.ws, connect);
    server.emit("message", { data: JSON.stringify({ type: "passcode", value: "123456" }) });
    server.emit("message", { data: new Uint8Array(MAX_QUEUED_BYTES + 1).buffer });

    expect(server.closed[0]).toEqual({ code: POLICY_VIOLATION_CLOSE, reason: "queue_overflow" });
  });

  it("客户端在建链前提前关闭 → 上游晚到后自动关闭，不泄漏连接", async () => {
    const server = createMockSocket();
    const upstream = createMockSocket();
    let resolveUpstream: ((ws: WebSocket) => void) | undefined;
    const connect = vi.fn(
      () =>
        new Promise<WebSocket>((resolve) => {
          resolveUpstream = resolve;
        }),
    );

    attachPasscodeGate(server.ws, connect);
    server.emit("message", { data: JSON.stringify({ type: "passcode", value: "123456" }) });
    server.emit("close", {});

    resolveUpstream?.(upstream.ws);
    await Promise.resolve();
    await Promise.resolve();

    expect(upstream.closed[0]).toEqual({ code: 1000, reason: "client_gone" });
  });

  it("正常路径：passcode + 预缓冲 hello 帧在上游建链后完整转发", async () => {
    const server = createMockSocket();
    const upstream = createMockSocket();
    let resolveUpstream: ((ws: WebSocket) => void) | undefined;
    const connect = vi.fn(
      () =>
        new Promise<WebSocket>((resolve) => {
          resolveUpstream = resolve;
        }),
    );

    attachPasscodeGate(server.ws, connect);
    server.emit("message", { data: JSON.stringify({ type: "passcode", value: "123456" }) });
    server.emit("message", { data: '{"type":"hello"}' });

    expect(connect).toHaveBeenCalledWith("123456");
    resolveUpstream?.(upstream.ws);
    await Promise.resolve();
    await Promise.resolve();

    expect(server.closed).toHaveLength(0);
    expect(upstream.sent).toEqual(['{"type":"hello"}']);
  });
});

describe("sanitizeRelayText（spawn-shell v1.2 透传合约锁）", () => {
  it("welcome 仅剥离 TURN 凭据，完整保留 host.capabilities.spawn", () => {
    const raw = JSON.stringify({
      type: "welcome",
      hostOnline: true,
      iceServers: [{ urls: "turn:example.com" }],
      iceProvider: "cloudflare",
      iceExpiresAt: "2026-12-25T10:00:00Z",
      clients: [
        {
          role: "host",
          capabilities: {
            spawn: { enabled: true, shells: ["zsh", "bash"], maxChildren: 4 },
          },
        },
      ],
    });
    const out = sanitizeRelayText(raw);
    expect(out).not.toBeNull();
    const parsed = JSON.parse(out ?? "{}") as Record<string, unknown>;
    expect(parsed.iceServers).toBeUndefined();
    expect(parsed.iceProvider).toBeUndefined();
    expect(parsed.clients).toEqual([
      {
        role: "host",
        capabilities: {
          spawn: { enabled: true, shells: ["zsh", "bash"], maxChildren: 4 },
        },
      },
    ]);
  });

  it("spawn-shell 与 spawn-shell-result 控制帧原样透传", () => {
    const req = JSON.stringify({
      v: 1,
      type: "spawn-shell",
      requestId: "req-1",
      shell: "zsh",
      cwd: "inherit",
    });
    const res = JSON.stringify({
      v: 1,
      type: "spawn-shell-result",
      requestId: "req-1",
      ok: true,
      code: "k8m2x9p5q7w3r6t8",
      session: "c6a2k.sh-1",
      mode: "viewer",
    });
    expect(sanitizeRelayText(req)).toBe(req);
    expect(sanitizeRelayText(res)).toBe(res);
  });
});
