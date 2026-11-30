// Viewer protocol e2e: TUI fixed-grid vs non-TUI reflow, plus live
// `display-size` grid changes and close-code driven reconnects, using a fake
// relay WebSocket. No browser/Playwright: this exercises the real viewer client.
import { CLOSE_CODES, encodeFrame } from "@limccn/tokimeki-protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TokimekiViewerClient,
  type DisplayInfo,
  type ViewerMode,
} from "../app/modules/tokimeki/viewer/client";

type Listener = (event: { readonly data?: unknown; readonly code?: number }) => void;

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];

  readyState = 0;
  binaryType = "blob";
  readonly sent: string[] = [];
  readonly #listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.#listeners.get(type) ?? [];
    listeners.push(listener);
    this.#listeners.set(type, listeners);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.emit("open");
  }

  message(data: string | ArrayBuffer): void {
    this.emit("message", { data });
  }

  /** Simulate a relay/server-initiated close carrying a close code. */
  relayClose(code: number): void {
    this.readyState = 3;
    this.emit("close", { code });
  }

  private emit(type: string, event: { readonly data?: unknown; readonly code?: number } = {}): void {
    for (const listener of this.#listeners.get(type) ?? []) listener(event);
  }
}

interface Harness {
  readonly client: TokimekiViewerClient;
  readonly socket: FakeSocket;
  readonly display: DisplayInfo[];
  readonly writes: Uint8Array[];
  readonly events: string[];
  readonly states: string[];
  readonly hostOnline: boolean[];
}

const startedClients: TokimekiViewerClient[] = [];
const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

function json(value: unknown): string {
  return JSON.stringify(value);
}

function fixedHost(cols: number, rows: number): string {
  return json({
    v: 1,
    type: "welcome",
    session: "demo",
    hostOnline: true,
    clients: [
      { role: "host", capabilities: { display: { modes: ["fixed-grid"], fixed: { cols, rows } } } },
    ],
  });
}

function reflowHost(): string {
  return json({
    v: 1,
    type: "welcome",
    session: "demo",
    hostOnline: true,
    clients: [{ role: "host" }],
  });
}

function displaySize(cols: number, rows: number): string {
  return json({ v: 1, type: "display-size", cols, rows });
}

function outputFrame(payload: string, seq = 1): ArrayBuffer {
  return encodeFrame({
    type: "output",
    seq,
    payload: textEncoder.encode(payload),
  }).slice().buffer;
}

function snapshotToFrame(targetId: string, seq: number, payload: string): ArrayBuffer {
  return encodeFrame({
    type: "snapshot_to",
    targetId,
    seq,
    payload: textEncoder.encode(payload),
  }).slice().buffer;
}

function waitForSocket(existing = 0): Promise<FakeSocket> {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const tick = (): void => {
      const socket = FakeSocket.instances.at(-1);
      if (FakeSocket.instances.length > existing && socket !== undefined) {
        resolve(socket);
        return;
      }
      attempts += 1;
      if (attempts > 50) {
        reject(new Error("viewer socket was not created"));
        return;
      }
      setTimeout(tick, 0);
    };
    tick();
  });
}

async function flushMicrotasks(rounds = 20): Promise<void> {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
}

async function startViewer(mode: ViewerMode = "viewer"): Promise<Harness> {
  const display: DisplayInfo[] = [];
  const writes: Uint8Array[] = [];
  const events: string[] = [];
  const states: string[] = [];
  const hostOnline: boolean[] = [];
  const client = new TokimekiViewerClient({
    code: "demo-code",
    session: "demo",
    mode,
    passcode: null,
    onWrite: (bytes) => {
      writes.push(bytes);
      events.push("write");
    },
    onSnapshot: (bytes) => {
      writes.push(bytes);
      events.push("snapshot");
    },
    onState: (state) => {
      states.push(state);
    },
    onHostOnline: (online) => {
      hostOnline.push(online);
    },
    onError: () => {},
    onDisplay: (info) => {
      display.push(info);
      events.push("display");
    },
  });
  const existing = FakeSocket.instances.length;
  client.start();
  const socket = await waitForSocket(existing);
  socket.open();
  startedClients.push(client);
  return { client, socket, display, writes, events, states, hostOnline };
}

function messagesOfType(socket: FakeSocket, type: string): Array<Record<string, unknown>> {
  return socket.sent
    .map((message) => JSON.parse(message) as Record<string, unknown>)
    .filter((message) => message.type === type);
}

function helloOf(socket: FakeSocket): Record<string, unknown> | undefined {
  return messagesOfType(socket, "hello")[0];
}

function clientIdOf(socket: FakeSocket): string {
  const clientId = helloOf(socket)?.clientId;
  if (typeof clientId !== "string") throw new Error("hello did not carry a clientId");
  return clientId;
}

function decodedWrites(harness: Harness): string[] {
  return harness.writes.map((bytes) => textDecoder.decode(bytes));
}

function sentTypes(socket: FakeSocket): Array<unknown> {
  return socket.sent.map((message) => (JSON.parse(message) as Record<string, unknown>).type);
}

async function settle(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

beforeEach(() => {
  FakeSocket.instances = [];
  startedClients.length = 0;
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("window", { location: { protocol: "http:", host: "localhost" } });
  vi.stubGlobal("fetch", async () =>
    new Response(JSON.stringify({ success: true }), { status: 200 }),
  );
});

afterEach(() => {
  for (const client of startedClients) client.stop();
  startedClients.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("viewer e2e: TUI fixed grid", () => {
  it("applies the host grid, cancels the pre-welcome resize, buffers output, and resyncs on a grid change", async () => {
    const harness = await startViewer();

    // The page fits the viewport before welcome; TUI must cancel this resize.
    harness.client.resize(150, 40);
    harness.socket.message(outputFrame("early-output"));
    harness.socket.message(fixedHost(120, 40));
    await settle(350);

    expect(harness.display).toEqual([{ fixed: { cols: 120, rows: 40 } }]);
    expect(harness.events).toEqual(["display", "write"]);
    expect(new TextDecoder().decode(harness.writes[0])).toBe("early-output");
    expect(messagesOfType(harness.socket, "resize")).toHaveLength(0);

    harness.socket.message(
      json({
        v: 1,
        type: "presence",
        clients: [
          {
            role: "host",
            capabilities: { display: { modes: ["fixed-grid"], fixed: { cols: 100, rows: 30 } } },
          },
        ],
      }),
    );
    await settle(20);

    expect(harness.display.at(-1)).toEqual({ fixed: { cols: 100, rows: 30 } });
    expect(messagesOfType(harness.socket, "resync")).toHaveLength(1);
  });
});

describe("viewer e2e: non-TUI reflow", () => {
  it("keeps the legacy resize path and writes live output", async () => {
    const harness = await startViewer();

    harness.client.resize(100, 30);
    harness.socket.message(reflowHost());
    await settle(350);

    expect(harness.display).toEqual([{ fixed: null }]);
    const resizes = messagesOfType(harness.socket, "resize");
    expect(resizes).toHaveLength(1);
    expect(resizes[0]).toMatchObject({ cols: 100, rows: 30 });

    harness.socket.message(outputFrame("live-output"));
    expect(harness.events).toEqual(["display", "write"]);
    expect(new TextDecoder().decode(harness.writes[0])).toBe("live-output");
  });
});

describe("viewer e2e: hello display capability", () => {
  it("advertises display.resize for viewers and listeners", async () => {
    const viewer = await startViewer("viewer");
    expect(helloOf(viewer.socket)?.capabilities).toMatchObject({
      display: { modes: ["viewport"], resize: 1 },
    });
    expect(helloOf(viewer.socket)?.capabilities).not.toHaveProperty("listener");

    const listener = await startViewer("listener");
    expect(helloOf(listener.socket)?.capabilities).toMatchObject({
      display: { modes: ["viewport"], resize: 1 },
      listener: { modes: ["snapshot-only"] },
    });
    // A listener never advertises a terminal size.
    expect(helloOf(listener.socket)).not.toHaveProperty("cols");
    expect(helloOf(listener.socket)).not.toHaveProperty("rows");
  });
});

describe("viewer e2e: display-size", () => {
  it("gates OUTPUT on the new grid until a matching snapshot arrives", async () => {
    const harness = await startViewer();
    harness.socket.message(fixedHost(120, 40));
    harness.socket.message(outputFrame("first-grid", 1));
    expect(decodedWrites(harness)).toEqual(["first-grid"]);

    harness.socket.message(displaySize(40, 80));
    expect(harness.display).toEqual([
      { fixed: { cols: 120, rows: 40 } },
      { fixed: { cols: 40, rows: 80 } },
    ]);

    // Incremental output rendered for the old grid is dropped.
    harness.socket.message(outputFrame("old-grid", 2));
    expect(decodedWrites(harness)).toEqual(["first-grid"]);

    // A snapshot addressed to another client does not clear the gate.
    harness.socket.message(snapshotToFrame("someone-else", 2, "not-mine"));
    expect(decodedWrites(harness)).toEqual(["first-grid"]);

    harness.socket.message(snapshotToFrame(clientIdOf(harness.socket), 2, "recovered"));
    expect(decodedWrites(harness)).toEqual(["first-grid", "recovered"]);

    // Output resumes on the new grid.
    harness.socket.message(outputFrame("new-grid", 3));
    expect(decodedWrites(harness)).toEqual(["first-grid", "recovered", "new-grid"]);
  });

  it("ignores invalid display-size messages and treats the same grid as a no-op", async () => {
    const harness = await startViewer();
    harness.socket.message(fixedHost(120, 40));
    expect(harness.display).toHaveLength(1);

    const invalid: unknown[] = [
      { v: 1, type: "display-size", cols: 0, rows: 80 },
      { v: 1, type: "display-size", cols: 40, rows: 0 },
      { v: 1, type: "display-size", cols: -40, rows: 80 },
      { v: 1, type: "display-size", cols: 40.5, rows: 80 },
      { v: 1, type: "display-size", cols: 40, rows: 80.5 },
      { v: 1, type: "display-size", cols: "40", rows: 80 },
      { v: 1, type: "display-size", rows: 80 },
      { v: 2, type: "display-size", cols: 40, rows: 80 },
      { v: 1, type: "display-size2", cols: 40, rows: 80 },
      { v: 1, type: "display-size", cols: 10001, rows: 1 },
      { v: 1, type: "display-size", cols: 2001, rows: 2000 },
      null,
      [],
      "junk",
    ];
    for (const message of invalid) harness.socket.message(json(message));
    expect(harness.display).toHaveLength(1);

    // The grid is unchanged: output still flows (no gate was entered).
    harness.socket.message(outputFrame("still-live", 1));
    expect(decodedWrites(harness)).toEqual(["still-live"]);

    // Same grid: no display event, no gate, no freeze.
    harness.socket.message(displaySize(120, 40));
    expect(harness.display).toHaveLength(1);
    harness.socket.message(outputFrame("still-live-again", 2));
    expect(decodedWrites(harness)).toEqual(["still-live", "still-live-again"]);
  });

  it("applies a display-size that arrives before welcome and still gates output", async () => {
    const harness = await startViewer();

    // A display-size can precede welcome; the client must apply the grid and
    // enter the gate with the pre-welcome seq threshold (0).
    harness.socket.message(displaySize(40, 80));
    expect(harness.display).toEqual([{ fixed: { cols: 40, rows: 80 } }]);

    // Binary frames are still buffered until welcome.
    harness.socket.message(outputFrame("buffered-old-grid", 1));
    expect(harness.writes).toHaveLength(0);

    // welcome carries the same grid: no duplicate display event and no resync.
    harness.socket.message(fixedHost(40, 80));
    expect(harness.display).toEqual([{ fixed: { cols: 40, rows: 80 } }]);
    expect(messagesOfType(harness.socket, "resync")).toHaveLength(0);

    // The flushed frame was rendered for the old grid and stays gated.
    expect(harness.writes).toHaveLength(0);

    harness.socket.message(snapshotToFrame(clientIdOf(harness.socket), 0, "fresh-grid"));
    expect(decodedWrites(harness)).toEqual(["fresh-grid"]);

    harness.socket.message(outputFrame("new-grid", 1));
    expect(decodedWrites(harness)).toEqual(["fresh-grid", "new-grid"]);
  });

  it("lets a restarted host's seq-0 snapshot clear the gate", async () => {
    const harness = await startViewer();
    harness.socket.message(fixedHost(120, 40));
    harness.socket.message(outputFrame("before", 1));
    harness.socket.message(displaySize(40, 80));
    // Old-grid output is gated; a host restart resets the output counter.
    harness.socket.message(outputFrame("stale", 2));
    harness.socket.message(json({ v: 1, type: "host", online: true }));

    harness.socket.message(snapshotToFrame(clientIdOf(harness.socket), 0, "restarted"));
    expect(decodedWrites(harness)).toEqual(["before", "restarted"]);

    harness.socket.message(outputFrame("after-restart", 1));
    expect(decodedWrites(harness)).toEqual(["before", "restarted", "after-restart"]);
  });

  it("sends exactly one resync after 1500ms when the recovery snapshot is late", async () => {
    const harness = await startViewer();
    harness.socket.message(fixedHost(120, 40));
    vi.useFakeTimers();
    harness.socket.message(displaySize(40, 80));

    await vi.advanceTimersByTimeAsync(1499);
    expect(messagesOfType(harness.socket, "resync")).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(messagesOfType(harness.socket, "resync")).toHaveLength(1);

    // One-shot: later output does not repeat the resync.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(messagesOfType(harness.socket, "resync")).toHaveLength(1);
  });

  it("keeps the listener silent while gated and applies its next snapshot", async () => {
    const harness = await startViewer("listener");
    harness.socket.message(fixedHost(120, 40));
    expect(harness.display.at(-1)).toEqual({ fixed: { cols: 120, rows: 40 } });

    vi.useFakeTimers();
    harness.socket.message(displaySize(40, 80));
    expect(harness.display.at(-1)).toEqual({ fixed: { cols: 40, rows: 80 } });

    // Output is dropped while the grid change is pending.
    harness.socket.message(outputFrame("old-grid", 1));
    expect(harness.writes).toHaveLength(0);

    // A listener never requests a resync; it waits for the periodic snapshot.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(messagesOfType(harness.socket, "resync")).toHaveLength(0);
    expect(sentTypes(harness.socket)).toEqual(["hello"]);

    harness.socket.message(snapshotToFrame(clientIdOf(harness.socket), 1, "listener-snapshot"));
    expect(decodedWrites(harness)).toEqual(["listener-snapshot"]);

    // Still no INPUT / ACK / resize / resync from either gate phase.
    await vi.advanceTimersByTimeAsync(500);
    expect(sentTypes(harness.socket)).toEqual(["hello"]);
  });
});

describe("viewer e2e: close codes", () => {
  it("reattaches with a fresh ticket and socket on close code 4000", async () => {
    let fetchCount = 0;
    vi.stubGlobal("fetch", async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    const harness = await startViewer();
    expect(fetchCount).toBe(1);

    vi.useFakeTimers();
    // A grid change already entered the snapshot gate; it must be discarded
    // with the closed socket instead of leaking into the reattached session.
    harness.socket.message(fixedHost(120, 40));
    harness.socket.message(displaySize(40, 80));
    expect(harness.display.at(-1)).toEqual({ fixed: { cols: 40, rows: 80 } });

    harness.socket.relayClose(CLOSE_CODES.slowConsumer);
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();

    expect(fetchCount).toBe(2);
    expect(FakeSocket.instances).toHaveLength(2);
    const socket = FakeSocket.instances.at(-1);
    expect(socket).not.toBe(harness.socket);
    expect(socket).toBeDefined();

    socket?.open();
    socket?.message(fixedHost(80, 24));
    expect(harness.display.at(-1)).toEqual({ fixed: { cols: 80, rows: 24 } });
    expect(harness.states.at(-1)).toBe("live");

    // The old gate is gone: live output on the new socket is written even
    // though no recovery snapshot has arrived yet.
    socket?.message(outputFrame("after-reattach", 1));
    expect(decodedWrites(harness)).toEqual(["after-reattach"]);
  });

  it("reconnects exactly once when a slow_consumer error is followed by close 4000", async () => {
    let fetchCount = 0;
    const pendingFetchReleases: Array<() => void> = [];
    vi.stubGlobal("fetch", () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
      }
      // Hold the reattach response so the server close can race the reconnect.
      return new Promise<Response>((resolve) => {
        pendingFetchReleases.push(() =>
          resolve(new Response(JSON.stringify({ success: true }), { status: 200 })),
        );
      });
    });
    const harness = await startViewer();
    expect(fetchCount).toBe(1);
    vi.useFakeTimers();

    // The relay announces the grid change with an error; the trailing close
    // 4000 arrives after the client has already begun reattaching.
    harness.socket.message(
      json({ v: 1, type: "error", code: "slow_consumer", message: "display grid changed" }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(fetchCount).toBe(2);
    expect(FakeSocket.instances).toHaveLength(1);

    harness.socket.relayClose(CLOSE_CODES.slowConsumer);
    pendingFetchReleases.shift()?.();
    await flushMicrotasks();
    expect(FakeSocket.instances).toHaveLength(2);

    // The late close was ignored by the socket-identity guard: no second
    // reconnect or reattach ticket, even after a full retry window.
    await vi.advanceTimersByTimeAsync(30_000);
    await flushMicrotasks();
    expect(fetchCount).toBe(2);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("keeps reconnecting past the retry budget because welcome resets the count", async () => {
    let fetchCount = 0;
    vi.stubGlobal("fetch", async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    const harness = await startViewer();
    vi.useFakeTimers();

    // Six round trips exceed MAX_RECONNECT_ATTEMPTS unless each welcome resets it.
    for (let round = 0; round < 6; round += 1) {
      const current = FakeSocket.instances.at(-1);
      expect(current).toBeDefined();
      current?.relayClose(CLOSE_CODES.slowConsumer);
      await vi.advanceTimersByTimeAsync(1000);
      await flushMicrotasks();
      expect(FakeSocket.instances.length).toBe(round + 2);
      const next = FakeSocket.instances.at(-1);
      next?.open();
      next?.message(fixedHost(120, 40));
    }

    expect(FakeSocket.instances).toHaveLength(7);
    expect(fetchCount).toBe(7);
    expect(harness.states).not.toContain("failed");
  });

  it("stops on close code 4004 (host exited)", async () => {
    const harness = await startViewer();
    vi.useFakeTimers();
    harness.socket.relayClose(CLOSE_CODES.hostExited);
    await vi.advanceTimersByTimeAsync(20_000);
    await flushMicrotasks();

    expect(FakeSocket.instances).toHaveLength(1);
    expect(harness.states.at(-1)).toBe("host-offline");
    expect(harness.hostOnline.at(-1)).toBe(false);
  });

  it("stops when the reattach ticket is gone (HTTP 410)", async () => {
    const harness = await startViewer();
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 410 }));
    vi.useFakeTimers();
    harness.socket.relayClose(CLOSE_CODES.slowConsumer);
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();

    expect(FakeSocket.instances).toHaveLength(1);
    expect(harness.states.at(-1)).toBe("invalid-link");
  });
});
