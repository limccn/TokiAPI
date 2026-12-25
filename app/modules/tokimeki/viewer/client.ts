// TokiAPI Web 终端客户端（无 React 依赖，可单测）。
//
// 浏览器只连 TokiAPI 同源 WS 代理；每次新建 WebSocket 前都重新 POST
// /api/tokimeki/attach 换一次性 ticket（D13）。Session JWT 从不进入浏览器。
import {
  CLOSE_CODES,
  decodeFrame,
  encodeFrame,
  PROTOCOL_VERSION,
} from "@limccn/tokimeki-protocol";
import { withAttachLock } from "./attach-mutex";
import {
  parseDisplaySize,
  resolveHostFixed,
  type DisplayFixedSize,
  type DisplayInfo,
} from "./display";

export type { DisplayFixedSize, DisplayInfo } from "./display";

export type ViewerMode = "viewer" | "listener";

export interface SpawnCapabilityInfo {
  readonly enabled: boolean;
  readonly shells?: readonly string[];
  readonly maxChildren?: number;
}

export interface SpawnShellRequest {
  readonly shell: string;
  readonly cwd: string;
  readonly label?: string;
}

export type SpawnShellOutcome =
  | {
      readonly ok: true;
      readonly code: string;
      readonly session: string;
      readonly mode: ViewerMode;
      readonly passcodeRequired?: boolean;
      readonly webUrl?: string;
      readonly expiresAt?: string;
    }
  | { readonly ok: false; readonly error: string };

export interface AttachMeta {
  readonly session?: string;
  readonly mode?: ViewerMode;
  readonly passcodeRequired?: boolean;
  readonly expiresAt?: string;
}

function extractInviteCodeFromWebUrl(webUrl: unknown): string | null {
  if (typeof webUrl !== "string" || webUrl.length === 0) return null;
  try {
    const parsed = new URL(webUrl);
    if (!parsed.hash.startsWith("#t-")) return null;
    const code = parsed.hash.slice(3);
    return code.length >= 8 ? code : null;
  } catch {
    return null;
  }
}

export function resolveHostSpawnCapability(clients: unknown): SpawnCapabilityInfo {
  if (!Array.isArray(clients)) return { enabled: false };
  for (const entry of clients) {
    if (typeof entry !== "object" || entry === null) continue;
    const client = entry as Record<string, unknown>;
    if (client.role !== "host") continue;
    const caps = client.capabilities;
    if (typeof caps !== "object" || caps === null) return { enabled: false };
    const spawn = (caps as Record<string, unknown>).spawn;
    if (typeof spawn !== "object" || spawn === null) return { enabled: false };
    const s = spawn as Record<string, unknown>;
    if (s.enabled !== true) return { enabled: false };
    const shells = Array.isArray(s.shells)
      ? s.shells.filter((item): item is string => typeof item === "string")
      : undefined;
    const maxChildren = typeof s.maxChildren === "number" ? s.maxChildren : undefined;
    return {
      enabled: true,
      ...(shells !== undefined ? { shells } : {}),
      ...(maxChildren !== undefined ? { maxChildren } : {}),
    };
  }
  return { enabled: false };
}

export type ViewerState =
  | "connecting"
  | "live"
  | "reconnecting"
  | "host-offline"
  | "invalid-link"
  | "failed";

export interface ViewerClientOptions {
  readonly code: string;
  readonly session: string;
  readonly mode: ViewerMode;
  readonly passcode: string | null;
  /** Force the proxy's first-frame gate even when the invite flag is false. */
  readonly passcodeGate?: boolean;
  /** Initial terminal size advertised in `hello` before the first resize. */
  readonly initialSize?: DisplayFixedSize;
  readonly onWrite: (bytes: Uint8Array) => void;
  readonly onSnapshot: (bytes: Uint8Array) => void;
  readonly onState: (state: ViewerState, detail?: string) => void;
  readonly onHostOnline: (online: boolean) => void;
  readonly onError: (message: string) => void;
  /** Resolved host display capability (fixed grid or legacy passthrough). */
  readonly onDisplay?: (info: DisplayInfo) => void;
  /** Latest invite metadata returned by POST /api/tokimeki/attach. */
  readonly onAttachMeta?: (meta: AttachMeta) => void;
  /** Resolved host spawn-shell capability (tokimeki protocol v1.2 RFC). */
  readonly onSpawnCapability?: (info: SpawnCapabilityInfo) => void;
  /** The relay requires a passcode the invite did not advertise. */
  readonly onPasscodeRequired?: (message: string) => void;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const ACK_INTERVAL_MS = 100;
const RESIZE_DEBOUNCE_MS = 250;
/** One-shot resync sent when the post-`display-size` recovery snapshot is late. */
const DISPLAY_RESYNC_TIMEOUT_MS = 1500;
const ATTACH_HANDSHAKE_LOCK_TIMEOUT_MS = 6000;
const SPAWN_REQUEST_TIMEOUT_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class TokimekiViewerClient {
  readonly #options: ViewerClientOptions;
  #resolvedSession: string;
  #resolvedMode: ViewerMode;
  #socket: WebSocket | null = null;
  #clientId = "";
  #lastSeq = 0;
  #stopped = false;
  #attempt = 0;
  #pendingAck: number | null = null;
  #ackTimer: ReturnType<typeof setTimeout> | null = null;
  #lastSize: { cols: number; rows: number } | null = null;
  #resizeTimer: ReturnType<typeof setTimeout> | null = null;
  #hostExited = false;
  #reconnectScheduled = false;
  /** True until the first `welcome` resolves the host display capability. */
  #displayPending = true;
  /** Binary frames received before `welcome`; flushed after the grid is applied. */
  #pendingFrames: Uint8Array[] = [];
  /** undefined = not resolved yet, null = legacy passthrough, object = fixed grid. */
  #lastDisplay: DisplayFixedSize | null | undefined = undefined;
  /**
   * Snapshot gate entered on a `display-size` grid change: while set, OUTPUT is
   * dropped (without advancing `#lastSeq`) until a matching SNAPSHOT_TO with
   * `seq >= afterSeq` arrives.
   */
  #displayGate: { afterSeq: number } | null = null;
  #displayResyncTimer: ReturnType<typeof setTimeout> | null = null;
  #pendingSpawns = new Map<
    string,
    {
      readonly resolve: (outcome: SpawnShellOutcome) => void;
      readonly timer: ReturnType<typeof setTimeout>;
    }
  >();

  constructor(options: ViewerClientOptions) {
    this.#options = options;
    this.#resolvedSession = options.session;
    this.#resolvedMode = options.mode;
    if (options.mode === "viewer" && options.initialSize !== undefined) {
      this.#lastSize = options.initialSize;
    }
  }

  start(): void {
    this.#stopped = false;
    void this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    this.#clearTimers();
    this.#clearDisplayGate();
    this.#rejectPendingSpawns("Session closed");
    this.#displayPending = false;
    this.#pendingFrames = [];
    const socket = this.#socket;
    this.#socket = null;
    if (socket !== null) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
  }

  /**
   * Request the attached host to spawn a sibling shell session over the live
   * viewer channel (tokimeki protocol v1.2 RFC).
   */
  spawnShell(request: SpawnShellRequest): Promise<SpawnShellOutcome> {
    if (this.#resolvedMode !== "viewer") {
      return Promise.resolve({
        ok: false,
        error: "Read-only listener cannot spawn shell sessions",
      });
    }
    const socket = this.#socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, error: "Session is not connected" });
    }
    const requestId = crypto.randomUUID();
    return new Promise<SpawnShellOutcome>((resolve) => {
      const timer = setTimeout(() => {
        this.#pendingSpawns.delete(requestId);
        resolve({
          ok: false,
          error: "Host did not reply to spawn-shell (upgrade host CLI or enable --allow-spawn)",
        });
      }, SPAWN_REQUEST_TIMEOUT_MS);
      this.#pendingSpawns.set(requestId, { resolve, timer });
      this.#sendControl({
        v: PROTOCOL_VERSION,
        type: "spawn-shell",
        requestId,
        clientId: this.#clientId,
        shell: request.shell,
        cwd: request.cwd,
        ...(request.label ? { label: request.label } : {}),
      });
    });
  }

  #rejectPendingSpawns(error: string): void {
    for (const entry of this.#pendingSpawns.values()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error });
    }
    this.#pendingSpawns.clear();
  }

  sendInput(bytes: Uint8Array): void {
    if (this.#resolvedMode !== "viewer") return;
    const socket = this.#socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(encodeFrame({ type: "input", payload: bytes }));
    } catch {
      // Socket closed between checks.
    }
  }

  resize(cols: number, rows: number): void {
    if (this.#resolvedMode !== "viewer") return;
    this.#lastSize = { cols, rows };
    if (this.#resizeTimer !== null) clearTimeout(this.#resizeTimer);
    this.#resizeTimer = setTimeout(() => {
      this.#resizeTimer = null;
      const size = this.#lastSize;
      if (size === null) return;
      this.#sendControl({ v: PROTOCOL_VERSION, type: "resize", clientId: this.#clientId, ...size });
    }, RESIZE_DEBOUNCE_MS);
  }

  /**
   * Ask the host for a fresh full snapshot. Used after the viewer switches to a
   * different fixed grid so bytes rendered under the old geometry are replaced.
   */
  resync(): void {
    if (this.#resolvedMode !== "viewer") return;
    this.#sendControl({ v: PROTOCOL_VERSION, type: "resync", clientId: this.#clientId });
  }

  #sendControl(message: Record<string, unknown>): void {
    const socket = this.#socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // Socket closed.
    }
  }

  #resolveDisplay(clients: unknown): void {
    this.#applyDisplay(resolveHostFixed(clients));
  }

  #applyDisplay(fixed: DisplayFixedSize | null): void {
    const previous = this.#lastDisplay;
    const unchanged =
      previous !== undefined &&
      ((previous === null && fixed === null) ||
        (previous !== null &&
          fixed !== null &&
          previous.cols === fixed.cols &&
          previous.rows === fixed.rows));
    if (unchanged) return;
    this.#lastDisplay = fixed;
    if (fixed !== null) {
      // Fixed-grid sessions must not resize the host; cancel any resize queued
      // during the pre-welcome fit and advertise the grid we actually render.
      if (this.#resizeTimer !== null) {
        clearTimeout(this.#resizeTimer);
        this.#resizeTimer = null;
      }
      this.#lastSize = fixed;
    }
    this.#options.onDisplay?.({ fixed });
    // A grid change after the initial welcome means the terminal may already
    // hold bytes rendered under the old geometry. Ask for a clean snapshot.
    if (previous !== undefined) {
      this.resync();
    }
  }

  #flushPendingFrames(): void {
    if (this.#pendingFrames.length === 0) return;
    const frames = this.#pendingFrames;
    this.#pendingFrames = [];
    for (const bytes of frames) this.#handleBinary(bytes);
  }

  /**
   * Apply a host `display-size` grid change.
   *
   * The new grid is applied synchronously so the terminal is already the target
   * size when the recovery snapshot is written. OUTPUT from the old grid is
   * gated until that snapshot arrives. A message equal to the current grid is a
   * no-op: the host may broadcast the size without scheduling a snapshot, and
   * gating then would freeze the viewer forever.
   */
  #applyDisplaySize(size: DisplayFixedSize): void {
    const previous = this.#lastDisplay;
    if (
      previous !== undefined &&
      previous !== null &&
      previous.cols === size.cols &&
      previous.rows === size.rows
    ) {
      return;
    }
    this.#lastDisplay = size;
    if (this.#resizeTimer !== null) {
      clearTimeout(this.#resizeTimer);
      this.#resizeTimer = null;
    }
    this.#lastSize = { cols: size.cols, rows: size.rows };
    this.#options.onDisplay?.({ fixed: size });
    this.#beginDisplayGate();
  }

  #beginDisplayGate(): void {
    this.#clearDisplayGate();
    // The recovery snapshot is produced after every frame applied so far, so
    // this threshold also rejects a snapshot taken before the grid change.
    this.#displayGate = { afterSeq: this.#lastSeq };
    if (this.#options.mode !== "viewer") return;
    // A listener must never send resync; it waits for the periodic snapshot.
    this.#displayResyncTimer = setTimeout(() => {
      this.#displayResyncTimer = null;
      if (this.#displayGate === null) return;
      this.resync();
    }, DISPLAY_RESYNC_TIMEOUT_MS);
  }

  #clearDisplayGate(): void {
    if (this.#displayResyncTimer !== null) {
      clearTimeout(this.#displayResyncTimer);
      this.#displayResyncTimer = null;
    }
    this.#displayGate = null;
  }

  #scheduleAck(seq: number): void {
    if (this.#options.mode !== "viewer") return;
    this.#pendingAck = seq;
    if (this.#ackTimer !== null) return;
    this.#ackTimer = setTimeout(() => {
      this.#ackTimer = null;
      const pending = this.#pendingAck;
      this.#pendingAck = null;
      if (pending === null) return;
      this.#sendControl({ v: PROTOCOL_VERSION, type: "ack", seq: String(pending) });
    }, ACK_INTERVAL_MS);
  }

  async #fetchTicket(): Promise<
    | { readonly status: "ok"; readonly meta?: AttachMeta }
    | { readonly status: "invalid" | "error" }
  > {
    try {
      const response = await fetch("/api/tokimeki/attach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ code: this.#options.code }),
      });
      if (response.status === 410) return { status: "invalid" };
      if (!response.ok) return { status: "error" };
      if (this.#options.onAttachMeta === undefined) {
        return { status: "ok" };
      }
      const body = (await response.json().catch(() => null)) as {
        session?: unknown;
        mode?: unknown;
        passcodeRequired?: unknown;
        expiresAt?: unknown;
      } | null;
      const session = typeof body?.session === "string" ? body.session : undefined;
      const mode: ViewerMode | undefined =
        body?.mode === "listener" ? "listener" : body?.mode === "viewer" ? "viewer" : undefined;
      const passcodeRequired =
        typeof body?.passcodeRequired === "boolean" ? body.passcodeRequired : undefined;
      const expiresAt = typeof body?.expiresAt === "string" ? body.expiresAt : undefined;
      const meta: AttachMeta = {
        ...(session !== undefined ? { session } : {}),
        ...(mode !== undefined ? { mode } : {}),
        ...(passcodeRequired !== undefined ? { passcodeRequired } : {}),
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      };
      return { status: "ok", meta };
    } catch {
      return { status: "error" };
    }
  }

  async #connect(): Promise<void> {
    if (this.#stopped) return;
    this.#reconnectScheduled = false;
    this.#clearDisplayGate();
    this.#options.onState(this.#attempt === 0 ? "connecting" : "reconnecting");

    // Serialize POST /api/tokimeki/attach -> WebSocket upgrade across panes so
    // concurrent multi-pane connects never overwrite the single attach cookie.
    const handshake = await withAttachLock(async () => {
      if (this.#stopped) return { status: "stopped" as const };
      const ticket = await this.#fetchTicket();
      if (ticket.status !== "ok") return ticket;
      if (ticket.meta !== undefined) {
        if (ticket.meta.session !== undefined) {
          this.#resolvedSession = ticket.meta.session;
        }
        if (ticket.meta.mode !== undefined) {
          this.#resolvedMode = ticket.meta.mode;
        }
        this.#options.onAttachMeta?.(ticket.meta);
        if (
          ticket.meta.passcodeRequired === true &&
          this.#options.passcode === null &&
          this.#options.onPasscodeRequired !== undefined
        ) {
          return { status: "passcode-required" as const };
        }
      }
      if (this.#stopped) return { status: "stopped" as const };

      // Hold binary output until the relay's `welcome` tells us the host grid.
      // The relay always sends `welcome` before routing any terminal bytes.
      this.#displayPending = true;
      this.#pendingFrames = [];
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = new URL(`${protocol}//${window.location.host}/api/tokimeki/ws`);
      if (this.#options.passcodeGate === true) {
        wsUrl.searchParams.set("gate", "1");
      }
      const socket = new WebSocket(wsUrl);
      socket.binaryType = "arraybuffer";
      this.#socket = socket;
      this.#clientId = crypto.randomUUID();

      const waitForUpgrade = new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(guard);
          resolve();
        };
        const guard = setTimeout(finish, ATTACH_HANDSHAKE_LOCK_TIMEOUT_MS);
        socket.addEventListener("open", finish, { once: true });
        socket.addEventListener("error", finish, { once: true });
        socket.addEventListener("close", finish, { once: true });
      });

      socket.addEventListener("open", () => {
        if (this.#options.passcode !== null) {
          socket.send(
            JSON.stringify({
              v: PROTOCOL_VERSION,
              type: "passcode",
              value: this.#options.passcode,
            }),
          );
        }
        const hello: Record<string, unknown> = {
          v: PROTOCOL_VERSION,
          type: "hello",
          role: this.#resolvedMode,
          session: this.#resolvedSession,
          clientId: this.#clientId,
          protocolVersion: PROTOCOL_VERSION,
          client: { name: "tokiapi-web", version: "1", kind: "web" },
          capabilities: {
            display: { modes: ["viewport"], resize: 1 },
            transports: { modes: ["relay"] },
            ...(this.#resolvedMode === "listener"
              ? { listener: { modes: ["snapshot-only"] } }
              : {}),
          },
          ...(this.#resolvedMode === "listener" || this.#lastSize === null
            ? {}
            : { cols: this.#lastSize.cols, rows: this.#lastSize.rows }),
        };
        socket.send(JSON.stringify(hello));
      });

      socket.addEventListener("message", (event) => {
        if (event.data instanceof ArrayBuffer) {
          this.#handleBinary(new Uint8Array(event.data));
          return;
        }
        if (typeof event.data === "string") {
          this.#handleText(event.data);
        }
      });

      socket.addEventListener("close", (event) => {
        if (this.#socket !== socket) return;
        this.#socket = null;
        this.#clearTimers();
        this.#clearDisplayGate();
        this.#rejectPendingSpawns("Connection closed");
        this.#displayPending = false;
        this.#pendingFrames = [];
        if (this.#stopped) return;
        if (this.#hostExited || event.code === CLOSE_CODES.hostExited) {
          this.#hostExited = true;
          this.#options.onHostOnline(false);
          this.#options.onState("host-offline");
          return;
        }
        this.#retryOrFail("Connection lost. Reconnecting…");
      });

      await waitForUpgrade;
      return { status: "ok" as const };
    });

    if (handshake.status === "passcode-required") {
      this.#stopped = true;
      this.#options.onPasscodeRequired?.("This session requires a passcode.");
      return;
    }
    if (handshake.status === "invalid") {
      this.#stopped = true;
      this.#options.onState("invalid-link");
      return;
    }
    if (handshake.status === "error") {
      this.#retryOrFail("The server is temporarily unavailable. Retrying…");
    }
  }

  #retryOrFail(detail: string): void {
    if (this.#stopped || this.#reconnectScheduled) return;
    this.#reconnectScheduled = true;
    this.#attempt += 1;
    if (this.#attempt > MAX_RECONNECT_ATTEMPTS) {
      this.#stopped = true;
      this.#options.onState("failed", detail);
      return;
    }
    const delay = Math.min(1000 * 2 ** (this.#attempt - 1), 15_000);
    this.#options.onState("reconnecting", detail);
    void sleep(delay).then(() => this.#connect());
  }

  #handleText(text: string): void {
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
      message = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    if (message.type === "welcome") {
      this.#attempt = 0;
      this.#options.onHostOnline(message.hostOnline === true);
      // Resolve the host grid before flushing any queued terminal bytes so the
      // first snapshot is written into the correct cols/rows.
      this.#displayPending = false;
      this.#resolveDisplay(message.clients);
      this.#options.onSpawnCapability?.(resolveHostSpawnCapability(message.clients));
      this.#flushPendingFrames();
      this.#options.onState("live");
      return;
    }
    if (message.type === "display-size") {
      const size = parseDisplaySize(message);
      if (size !== null) this.#applyDisplaySize(size);
      return;
    }
    if (message.type === "presence") {
      this.#resolveDisplay(message.clients);
      this.#options.onSpawnCapability?.(resolveHostSpawnCapability(message.clients));
      return;
    }
    if (message.type === "peer-joined") {
      if (message.role === "host") {
        const hostEntry = [{ role: "host", capabilities: message.capabilities }];
        this.#applyDisplay(resolveHostFixed(hostEntry));
        this.#options.onSpawnCapability?.(resolveHostSpawnCapability(hostEntry));
      }
      return;
    }
    if (message.type === "spawn-shell-result") {
      const requestId = typeof message.requestId === "string" ? message.requestId : "";
      const pending = this.#pendingSpawns.get(requestId);
      if (!pending) return;
      this.#pendingSpawns.delete(requestId);
      clearTimeout(pending.timer);
      const resolvedCode =
        typeof message.code === "string" && message.code.length > 0
          ? message.code
          : extractInviteCodeFromWebUrl(message.webUrl);
      if (
        message.ok === true &&
        resolvedCode !== null &&
        typeof message.session === "string"
      ) {
        const mode: ViewerMode = message.mode === "listener" ? "listener" : "viewer";
        const expiresAt = typeof message.expiresAt === "string" ? message.expiresAt : undefined;
        const webUrl = typeof message.webUrl === "string" ? message.webUrl : undefined;
        const passcodeRequired =
          typeof message.passcodeRequired === "boolean" ? message.passcodeRequired : undefined;
        pending.resolve({
          ok: true,
          code: resolvedCode,
          session: message.session,
          mode,
          ...(passcodeRequired !== undefined ? { passcodeRequired } : {}),
          ...(webUrl !== undefined ? { webUrl } : {}),
          ...(expiresAt !== undefined ? { expiresAt } : {}),
        });
      } else {
        const errMsg =
          typeof message.message === "string"
            ? message.message
            : typeof message.error === "string"
              ? message.error
              : "Host rejected spawn-shell request";
        pending.resolve({ ok: false, error: errMsg });
      }
      return;
    }
    if (message.type === "host") {
      const online = message.online === true;
      this.#hostExited = false;
      // A restarted host starts its output counter at 0; reset the reducer so
      // its seq-0 snapshot and early frames are not dropped as stale.
      if (online) {
        this.#lastSeq = 0;
        // The gate's threshold must follow the restarted counter too, or the
        // seq-0 recovery snapshot would be rejected as pre-change.
        if (this.#displayGate !== null) this.#displayGate.afterSeq = 0;
      }
      this.#options.onHostOnline(online);
      this.#options.onState("live");
      return;
    }
    if (message.type === "ping") {
      this.#sendControl({ v: PROTOCOL_VERSION, type: "pong", ts: message.ts });
      return;
    }
    if (message.type === "host-exited") {
      this.#hostExited = true;
      this.#options.onHostOnline(false);
      this.#options.onState("host-offline");
      return;
    }
    if (message.type === "error") {
      const code = typeof message.code === "string" ? message.code : "internal";
      const detail = typeof message.message === "string" ? message.message : "Relay error";
      if (code === "slow_consumer") {
        // Close this socket first; the close handler is then ignored by its
        // identity guard, avoiding a second concurrent reconnect.
        const socket = this.#socket;
        this.#socket = null;
        try {
          socket?.close();
        } catch {
          // Already closed.
        }
        this.#retryOrFail("The viewer fell behind. Reconnecting…");
        return;
      }
      if (code.startsWith("passcode_")) {
        this.#stopped = true;
        this.#options.onPasscodeRequired?.(detail);
        return;
      }
      if (code === "host_offline") {
        this.#options.onHostOnline(false);
        this.#options.onState("live");
        return;
      }
      if (code === "invalid_session" && /host must connect first/i.test(detail)) {
        this.#retryOrFail("Waiting for the host to start…");
        return;
      }
      if (code === "host_exited") {
        this.#hostExited = true;
        this.#options.onHostOnline(false);
        this.#options.onState("host-offline");
        return;
      }
      this.#stopped = true;
      this.#options.onState("failed", detail);
      this.#options.onError(detail);
    }
  }

  #handleBinary(bytes: Uint8Array): void {
    if (this.#displayPending) {
      this.#pendingFrames.push(bytes);
      return;
    }
    let frame: ReturnType<typeof decodeFrame>;
    try {
      frame = decodeFrame(bytes);
    } catch {
      return;
    }
    const gate = this.#displayGate;
    if (gate !== null) {
      if (frame.type === "output") {
        // Bytes rendered for the previous grid; do not advance `#lastSeq`, or
        // the recovery snapshot's seq would look stale.
        return;
      }
      if (frame.type !== "snapshot_to") return;
      if (frame.targetId !== this.#clientId || frame.seq < gate.afterSeq) return;
      this.#clearDisplayGate();
      this.#lastSeq = frame.seq;
      this.#options.onSnapshot(frame.payload);
      this.#scheduleAck(frame.seq);
      return;
    }
    if (frame.type === "output") {
      if (frame.seq <= this.#lastSeq) return;
      this.#lastSeq = frame.seq;
      this.#options.onWrite(frame.payload);
      this.#scheduleAck(frame.seq);
      return;
    }
    if (frame.type === "snapshot_to") {
      if (frame.targetId !== this.#clientId || frame.seq < this.#lastSeq) return;
      this.#lastSeq = frame.seq;
      this.#options.onSnapshot(frame.payload);
      this.#scheduleAck(frame.seq);
    }
  }

  #clearTimers(): void {
    if (this.#ackTimer !== null) {
      clearTimeout(this.#ackTimer);
      this.#ackTimer = null;
    }
    if (this.#resizeTimer !== null) {
      clearTimeout(this.#resizeTimer);
      this.#resizeTimer = null;
    }
  }
}
