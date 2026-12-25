// Real multi-pane live terminal powered by TokimekiViewerClient + @xterm/xterm.
// Uses attachMutex internally (via TokimekiViewerClient) so multiple simultaneous panes
// never collide on the single `tokimeki_attach` HttpOnly cookie.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { Terminal } from "@xterm/xterm";
import {
  AlertTriangle,
  Clock,
  Eye,
  GitFork,
  Keyboard,
  Lock,
  Maximize2,
  Minimize2,
  Plug,
  Power,
  SendHorizontal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  TokimekiViewerClient,
  type DisplayFixedSize,
  type ViewerState,
} from "../../viewer/client";
import { computeFixedLayout } from "../../viewer/display";
import {
  applyModifiersToInput,
  encodeTerminalKey,
  NO_MODIFIERS,
  toggleModifier,
  type ModifierId,
  type ModifierState,
  type TerminalKeyId,
} from "../../viewer/keymap";
import { MobileKeypad } from "../../viewer/mobile-keypad";
import {
  forgetPasscodeValue,
  readRememberedPasscode,
  rememberPasscode,
} from "../../viewer/passcode-store";
import { formatExpiryBadge } from "../handoff";
import type { SessionMetaPatch } from "../hooks/use-workbench-store";
import type { LocalSessionItem, PaneSlot } from "../types";

type LivePhase =
  | "connecting"
  | "passcode"
  | "live"
  | "disconnected"
  | "invalid-link"
  | "error";

const MIN_PASSCODE_LENGTH = 6;
const TEXT_ENCODER = new TextEncoder();

export interface TerminalPaneLiveProps {
  readonly slot: PaneSlot;
  readonly slotTag?: string;
  readonly session: LocalSessionItem;
  readonly focused: boolean;
  readonly canExpandToSingle: boolean;
  readonly isTouchDevice: boolean;
  readonly onFocus: () => void;
  readonly onExpandToSingle: () => void;
  readonly onClosePane: () => void;
  readonly onToggleConnection: (sessionId: string) => void;
  readonly onRequestSpawnShell: (session: LocalSessionItem) => void;
  readonly onUpdateSessionMeta: (sessionId: string, patch: SessionMetaPatch) => void;
  readonly onRegisterLiveClient: (
    sessionId: string,
    client: TokimekiViewerClient | null,
  ) => void;
}

export function TerminalPaneLive({
  slotTag,
  session,
  focused,
  canExpandToSingle,
  isTouchDevice,
  onFocus,
  onExpandToSingle,
  onClosePane,
  onToggleConnection,
  onRequestSpawnShell,
  onUpdateSessionMeta,
  onRegisterLiveClient,
}: TerminalPaneLiveProps) {
  const paneRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<TokimekiViewerClient | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const layoutRafRef = useRef<number | null>(null);
  const fixedRef = useRef<DisplayFixedSize | null>(null);
  const fitScreenRef = useRef(true);
  const relayoutRef = useRef<(() => void) | null>(null);
  const startedRef = useRef(false);
  const modifiersRef = useRef<ModifierState>(NO_MODIFIERS);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const keypadInteractingRef = useRef(false);
  const latestRef = useRef({
    onFocus,
    onRegisterLiveClient,
    onUpdateSessionMeta,
    isTouchDevice,
    sessionSlug: session.sessionSlug,
    mode: session.mode,
  });
  latestRef.current = {
    onFocus,
    onRegisterLiveClient,
    onUpdateSessionMeta,
    isTouchDevice,
    sessionSlug: session.sessionSlug,
    mode: session.mode,
  };

  const [phase, setPhase] = useState<LivePhase>(() =>
    session.status === "offline" ? "disconnected" : "connecting",
  );
  const [viewerState, setViewerState] = useState<ViewerState>("connecting");
  const [hostOnline, setHostOnline] = useState(true);
  const [detail, setDetail] = useState<string | null>(null);
  const [passcode, setPasscode] = useState("");
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [fixedSize, setFixedSize] = useState<DisplayFixedSize | null>(null);
  const [fitScreen, setFitScreen] = useState(true);
  const [systemKeyboardVisible, setSystemKeyboardVisible] = useState(false);
  const [desktopKeypadOpen, setDesktopKeypadOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [modifiers, setModifiers] = useState<ModifierState>(NO_MODIFIERS);
  const [paneWide, setPaneWide] = useState(false);

  const isOffline = session.status === "offline";

  useEffect(() => {
    const el = paneRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setPaneWide(el.clientWidth >= 680);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [session.id]);

  const teardown = useCallback(() => {
    clientRef.current?.stop();
    clientRef.current = null;
    onRegisterLiveClient(session.id, null);
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (layoutRafRef.current !== null) {
      cancelAnimationFrame(layoutRafRef.current);
      layoutRafRef.current = null;
    }
    relayoutRef.current = null;
    terminalRef.current?.dispose();
    terminalRef.current = null;
    startedRef.current = false;
  }, [onRegisterLiveClient, session.id]);

  // Mount xterm + start TokimekiViewerClient (performs the single authoritative
  // serialized POST /api/tokimeki/attach -> WS upgrade handshake).
  const begin = useCallback(
    async (passcodeValue: string | null) => {
      if (startedRef.current) return;
      startedRef.current = true;
      const [{ Terminal: Xterm }, { FitAddon: XtermFitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      await import("@xterm/xterm/css/xterm.css");
      const host = hostRef.current;
      if (host === null) {
        startedRef.current = false;
        return;
      }

      teardown();
      startedRef.current = true;
      host.replaceChildren();
      host.style.removeProperty("width");
      host.style.removeProperty("height");
      host.style.transform = "";
      fixedRef.current = null;
      fitScreenRef.current = true;
      setFixedSize(null);
      setFitScreen(true);

      const terminal = new Xterm({
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        theme: { background: "#070b12", foreground: "#e2e8f0", cursor: "#38bdf8" },
        scrollback: 5000,
        convertEol: false,
      });
      const fit = new XtermFitAddon();
      terminal.loadAddon(fit);
      terminal.open(host);
      terminal.textarea?.addEventListener("focus", () => {
        latestRef.current.onFocus();
        if (latestRef.current.isTouchDevice) setSystemKeyboardVisible(true);
      });
      terminalRef.current = terminal;

      const relayout = (): void => {
        const viewport = viewportRef.current;
        if (viewport === null) return;
        const fixed = fixedRef.current;
        if (fixed === null) {
          const sizer = sizerRef.current;
          if (sizer !== null) {
            sizer.style.width = "100%";
            sizer.style.height = "100%";
          }
          host.style.removeProperty("width");
          host.style.removeProperty("height");
          host.style.transform = "";
          if (viewport.clientWidth > 0 && viewport.clientHeight > 0) {
            fit.fit();
            clientRef.current?.resize(terminal.cols, terminal.rows);
          }
          return;
        }
        if (terminal.cols !== fixed.cols || terminal.rows !== fixed.rows) {
          terminal.resize(fixed.cols, fixed.rows);
        }
        const screen = host.querySelector<HTMLElement>(".xterm-screen");
        if (screen === null) return;
        const width = screen.offsetWidth;
        const height = screen.offsetHeight;
        const viewportEl = host.querySelector<HTMLElement>(".xterm-viewport");
        const scrollbar =
          viewportEl === null
            ? 0
            : Math.max(0, viewportEl.offsetWidth - viewportEl.clientWidth);
        const boxWidth = width + scrollbar;
        const layout = computeFixedLayout(
          viewport.clientWidth,
          viewport.clientHeight,
          boxWidth,
          height,
        );
        if (layout === null) return;
        const scale = fitScreenRef.current
          ? layout.scale
          : Math.min(1, viewport.clientHeight / height);
        const sizer = sizerRef.current;
        if (sizer !== null) {
          sizer.style.width = `${boxWidth * scale}px`;
          sizer.style.height = `${height * scale}px`;
        }
        host.style.width = `${boxWidth}px`;
        host.style.height = `${height}px`;
        host.style.transform = `scale(${scale})`;
      };

      const scheduleRelayout = (): void => {
        if (layoutRafRef.current !== null) cancelAnimationFrame(layoutRafRef.current);
        layoutRafRef.current = requestAnimationFrame(() => {
          layoutRafRef.current = requestAnimationFrame(() => {
            layoutRafRef.current = null;
            relayout();
          });
        });
      };
      relayoutRef.current = scheduleRelayout;

      const viewport = viewportRef.current;
      if (viewport !== null && viewport.clientWidth > 0 && viewport.clientHeight > 0) {
        fit.fit();
      }

      const client = new TokimekiViewerClient({
        code: session.code,
        session: latestRef.current.sessionSlug,
        mode: latestRef.current.mode,
        passcode: passcodeValue,
        passcodeGate: passcodeValue !== null,
        initialSize: { cols: terminal.cols, rows: terminal.rows },
        onWrite: (bytes) => terminal.write(bytes),
        onSnapshot: (bytes) => {
          terminal.reset();
          terminal.write(bytes);
        },
        onAttachMeta: (meta) => {
          latestRef.current.onUpdateSessionMeta(session.id, {
            ...(meta.session !== undefined ? { sessionSlug: meta.session } : {}),
            ...(meta.mode !== undefined ? { mode: meta.mode } : {}),
            ...(meta.passcodeRequired !== undefined
              ? { passcodeRequired: meta.passcodeRequired }
              : {}),
            ...(meta.expiresAt !== undefined ? { expiresAt: meta.expiresAt } : {}),
          });
        },
        onSpawnCapability: (cap) => {
          latestRef.current.onUpdateSessionMeta(session.id, {
            supportsSpawn: cap.enabled,
            ...(cap.shells !== undefined ? { allowedSpawnShells: cap.shells } : {}),
          });
        },
        onDisplay: ({ fixed }) => {
          const previous = fixedRef.current;
          const changed =
            previous === null || fixed === null
              ? previous !== fixed
              : previous.cols !== fixed.cols || previous.rows !== fixed.rows;
          fixedRef.current = fixed;
          setFixedSize(fixed);
          if (fixed !== null && (terminal.cols !== fixed.cols || terminal.rows !== fixed.rows)) {
            terminal.resize(fixed.cols, fixed.rows);
          }
          if (changed) scheduleRelayout();
        },
        onState: (state, message) => {
          setViewerState(state);
          if (message !== undefined) setDetail(message);
          if (state === "live") {
            setPhase("live");
            latestRef.current.onUpdateSessionMeta(session.id, { status: "live" });
          } else if (state === "connecting" || state === "reconnecting") {
            latestRef.current.onUpdateSessionMeta(session.id, { status: "connecting" });
          } else if (state === "invalid-link") {
            setPhase("invalid-link");
            latestRef.current.onUpdateSessionMeta(session.id, { status: "offline" });
          } else if (state === "failed") {
            setPhase("error");
            latestRef.current.onUpdateSessionMeta(session.id, { status: "offline" });
          } else if (state === "host-offline") {
            setPhase("live");
            setHostOnline(false);
            latestRef.current.onUpdateSessionMeta(session.id, { status: "offline" });
          }
        },
        onHostOnline: (online) => {
          setHostOnline(online);
          if (online) latestRef.current.onUpdateSessionMeta(session.id, { status: "live" });
        },
        onPasscodeRequired: (message) => {
          forgetPasscodeValue(session.code);
          setPasscode("");
          setPasscodeError(message);
          setPhase("passcode");
          startedRef.current = false;
          latestRef.current.onUpdateSessionMeta(session.id, {
            passcodeRequired: true,
            status: "passcode-locked",
          });
        },
        onError: (message) => setDetail(message),
      });

      clientRef.current = client;
      latestRef.current.onRegisterLiveClient(session.id, client);
      terminal.onResize(() => scheduleRelayout());

      terminal.onData((data) =>
        client.sendInput(
          TEXT_ENCODER.encode(applyModifiersToInput(data, modifiersRef.current)),
        ),
      );
      if (viewport !== null && typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(() => scheduleRelayout());
        observer.observe(viewport);
        observerRef.current = observer;
      }
      scheduleRelayout();
      client.start();
    },
    [session.code, session.id, teardown],
  );

  useEffect(() => {
    if (isOffline) {
      teardown();
      setPhase("disconnected");
      return;
    }
    if (startedRef.current) return;
    const remembered = readRememberedPasscode(session.code);
    if (remembered.value !== null && (session.passcodeRequired || remembered.needed)) {
      setPasscode(remembered.value);
      setPhase("connecting");
      void begin(remembered.value);
      return;
    }
    if (session.passcodeRequired) {
      setPhase("passcode");
      latestRef.current.onUpdateSessionMeta(session.id, { status: "passcode-locked" });
      return;
    }
    setPhase("connecting");
    void begin(null);
  }, [begin, isOffline, session.code, session.id, session.passcodeRequired, teardown]);

  useEffect(() => () => teardown(), [teardown]);

  const sendKey = (id: TerminalKeyId): void => {
    clientRef.current?.sendInput(
      TEXT_ENCODER.encode(encodeTerminalKey(id, modifiersRef.current)),
    );
  };

  const sendRawSequence = (sequence: string): void => {
    clientRef.current?.sendInput(TEXT_ENCODER.encode(sequence));
  };

  const toggleMod = (id: ModifierId): void => {
    setModifiers((prev) => {
      const next = toggleModifier(prev, id);
      modifiersRef.current = next;
      return next;
    });
  };

  const pasteClipboard = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.length > 0) {
        clientRef.current?.sendInput(TEXT_ENCODER.encode(text));
      }
    } catch {
      // Clipboard unavailable or denied.
    }
  };

  const resizeComposer = (element: HTMLTextAreaElement): void => {
    element.style.height = "auto";
    const border = element.offsetHeight - element.clientHeight;
    element.style.height = `${element.scrollHeight + border}px`;
  };

  const revealComposerEnd = (element: HTMLTextAreaElement): void => {
    const end = element.value.length;
    element.setSelectionRange(end, end);
    element.scrollTop = element.scrollHeight;
  };

  const toggleSystemKeyboard = (): void => {
    if (systemKeyboardVisible) {
      setSystemKeyboardVisible(false);
      composerRef.current?.blur();
      terminalRef.current?.blur();
      return;
    }
    flushSync(() => setSystemKeyboardVisible(true));
    const composer = composerRef.current;
    if (composer === null) return;
    resizeComposer(composer);
    composer.focus();
    revealComposerEnd(composer);
    requestAnimationFrame(() => {
      const current = composerRef.current;
      if (current === null || document.activeElement !== current) return;
      resizeComposer(current);
      revealComposerEnd(current);
    });
  };

  const sendDraft = (): void => {
    if (draft.trim().length === 0) return;
    const normalized = draft.replace(/\r\n?/g, "\n").replace(/\n/g, "\r");
    const payload = normalized.endsWith("\r") ? normalized : `${normalized}\r`;
    clientRef.current?.sendInput(TEXT_ENCODER.encode(payload));
    setDraft("");
    requestAnimationFrame(() => {
      const composer = composerRef.current;
      if (composer !== null) {
        resizeComposer(composer);
        composer.focus();
        revealComposerEnd(composer);
      }
    });
  };

  const toggleFitScreen = (): void => {
    const next = !fitScreenRef.current;
    fitScreenRef.current = next;
    setFitScreen(next);
    const scroller = scrollRef.current;
    if (scroller !== null) {
      scroller.scrollLeft = 0;
      scroller.scrollTop = 0;
    }
    relayoutRef.current?.();
  };

  const submitPasscode = (event: FormEvent) => {
    event.preventDefault();
    const value = passcode.trim();
    if (value.length < MIN_PASSCODE_LENGTH) {
      setPasscodeError("Passcode must be at least 6 characters");
      return;
    }
    rememberPasscode(session.code, value);
    setPasscodeError(null);
    setPhase("connecting");
    void begin(value);
  };

  const expiry = formatExpiryBadge(session.expiresAt);
  const canSpawn =
    phase === "live" &&
    hostOnline &&
    session.mode === "viewer" &&
    session.supportsSpawn;
  const showOverlay =
    phase === "live" && (viewerState !== "live" || !hostOnline);
  const showKeypad =
    phase === "live" &&
    session.mode === "viewer" &&
    focused &&
    (isTouchDevice || desktopKeypadOpen);

  return (
    <section
      ref={paneRef}
      aria-label={`Terminal pane: ${session.label}`}
      onMouseDown={onFocus}
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-[#070b12] transition-colors",
        focused ? "border-primary/70" : "border-border/90",
      )}
    >
      {/* Pane header */}
      <header className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border/80 bg-[hsl(222_44%_10%)] px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {slotTag && (
            <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              {slotTag}
            </span>
          )}
          <span
            className={cn(
              "inline-block size-2 shrink-0 rounded-full",
              phase === "live" && hostOnline && viewerState === "live" && "bg-emerald-400",
              (phase === "connecting" || viewerState === "connecting" || viewerState === "reconnecting") &&
                "bg-amber-400 animate-pulse",
              phase === "passcode" && "bg-amber-400",
              (phase === "disconnected" ||
                phase === "invalid-link" ||
                phase === "error" ||
                !hostOnline) &&
                "bg-slate-500",
            )}
            aria-hidden="true"
          />
          <span className="truncate text-xs font-medium text-foreground">
            {session.label}
          </span>
          {session.mode === "listener" && (
            <Eye
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-label="Read-only listener"
            />
          )}
          {expiry && (
            <span
              title={expiry.title}
              className={cn(
                "hidden shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline-flex",
                expiry.expired
                  ? "bg-rose-500/15 text-rose-400"
                  : expiry.soon
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-muted text-muted-foreground",
              )}
            >
              <Clock className="size-2.5" aria-hidden="true" />
              <span>{expiry.label}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {fixedSize !== null && phase === "live" && (
            <button
              type="button"
              onClick={toggleFitScreen}
              title={fitScreen ? "Disable fit to screen" : "Fit to screen"}
              aria-label={fitScreen ? "Disable fit to screen" : "Fit to screen"}
              aria-pressed={fitScreen}
              className={cn(
                "flex size-6 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                fitScreen
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {fitScreen ? (
                <Minimize2 className="size-3" />
              ) : (
                <Maximize2 className="size-3" />
              )}
            </button>
          )}

          {!isTouchDevice && phase === "live" && session.mode === "viewer" && (
            <button
              type="button"
              onClick={() => {
                onFocus();
                setDesktopKeypadOpen((v) => !v);
              }}
              aria-pressed={desktopKeypadOpen}
              aria-label="Toggle Agent keypad"
              title="Toggle Agent keypad"
              className={cn(
                "flex size-6 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                desktopKeypadOpen
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Keyboard className="size-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            disabled={!canSpawn}
            onClick={() => onRequestSpawnShell(session)}
            aria-label="New Shell"
            title={
              canSpawn
                ? "Spawn new shell (tokimeki v1.2)"
                : session.mode === "listener"
                  ? "Read-only listener cannot spawn shells"
                  : phase !== "live" || !hostOnline
                    ? "Connect session to spawn shells"
                    : "Host does not advertise spawn-shell capability"
            }
            className={cn(
              "flex size-6 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              canSpawn
                ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                : "cursor-not-allowed border-border/60 bg-transparent text-muted-foreground/40",
            )}
          >
            <GitFork className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onToggleConnection(session.id)}
            title={isOffline ? "Reconnect" : "Disconnect"}
            aria-label={isOffline ? "Reconnect" : "Disconnect"}
            className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isOffline ? (
              <Plug className="size-3.5 text-emerald-400" />
            ) : (
              <Power className="size-3.5" />
            )}
          </button>

          {canExpandToSingle && (
            <button
              type="button"
              onClick={onExpandToSingle}
              title="Maximize pane"
              aria-label="Maximize pane"
              className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Maximize2 className="size-3" />
            </button>
          )}

          <button
            type="button"
            onClick={onClosePane}
            title="Close pane"
            aria-label="Close pane"
            className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </header>

      {/* Body states */}
      {phase === "invalid-link" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
          <AlertTriangle className="size-5 text-amber-400" aria-hidden="true" />
          <p className="text-xs font-medium text-foreground">
            Link is invalid or expired
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onClosePane}
          >
            Close pane
          </Button>
        </div>
      ) : phase === "disconnected" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-4 text-center">
          <p className="text-xs font-medium text-foreground">Disconnected</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onToggleConnection(session.id)}
          >
            <Plug className="mr-1.5 size-3.5" />
            Reconnect
          </Button>
        </div>
      ) : phase === "passcode" ? (
        <div className="flex flex-1 flex-col items-center justify-center p-4">
          <form
            onSubmit={submitPasscode}
            className="w-full max-w-xs space-y-3 rounded-lg border border-border bg-card p-4"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <Lock className="size-4 text-amber-400" aria-hidden="true" />
              <span>Passcode required</span>
            </div>
            <Input
              type="password"
              autoComplete="off"
              aria-label="Session passcode"
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                if (passcodeError) setPasscodeError(null);
              }}
              placeholder="Passcode"
              className="text-base sm:text-sm"
            />
            {passcodeError !== null && (
              <p role="alert" className="text-xs text-destructive">
                {passcodeError}
              </p>
            )}
            <Button type="submit" size="sm" className="w-full">
              Unlock
            </Button>
          </form>
        </div>
      ) : (
        <>
          <div ref={viewportRef} className="relative min-h-0 flex-1 overflow-hidden">
            <div
              ref={scrollRef}
              className={cn(
                "absolute inset-0",
                fitScreen
                  ? "flex items-center justify-center overflow-hidden"
                  : "overflow-x-auto overflow-y-hidden",
              )}
            >
              <div ref={sizerRef} className="relative h-full w-full shrink-0 overflow-hidden">
                <div
                  ref={hostRef}
                  className="absolute left-0 top-0 h-full w-full origin-top-left overflow-hidden"
                />
              </div>
            </div>

            {(phase === "connecting" || phase === "error" || showOverlay) && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#070b12]/75 p-4 text-center">
                <div className="pointer-events-auto max-w-xs space-y-2 rounded-lg border border-border bg-card/95 px-4 py-3 shadow-lg">
                  <p role="status" aria-live="polite" className="text-xs font-medium text-foreground">
                    {phase === "error"
                      ? "Connection failed"
                      : !hostOnline
                        ? "Host is offline"
                        : viewerState === "reconnecting"
                          ? "Reconnecting…"
                          : "Connecting…"}
                  </p>
                  {detail && <p className="text-[11px] text-muted-foreground">{detail}</p>}
                  {phase === "error" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onToggleConnection(session.id)}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {showKeypad && (
            <>
              {systemKeyboardVisible && (
                <div className="shrink-0 border-t border-border/80 bg-[hsl(222_47%_6%)] px-1.5 pt-1.5">
                  <div className="flex items-end gap-1.5">
                    <textarea
                      ref={composerRef}
                      rows={1}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        resizeComposer(e.currentTarget);
                      }}
                      onBlur={() => {
                        window.setTimeout(() => {
                          if (keypadInteractingRef.current) return;
                          const active = document.activeElement;
                          if (
                            active !== composerRef.current &&
                            active !== terminalRef.current?.textarea
                          ) {
                            setSystemKeyboardVisible(false);
                          }
                        }, 0);
                      }}
                      placeholder="Type prompt or command, then send…"
                      aria-label="Terminal input buffer"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-md border border-input bg-card px-3 py-2 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
                    />
                    <button
                      type="button"
                      aria-label="Send buffered input"
                      title="Send"
                      disabled={draft.trim().length === 0}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        sendDraft();
                      }}
                      className="flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-40"
                    >
                      <SendHorizontal className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
              <MobileKeypad
                layout={paneWide ? "landscape" : "portrait"}
                modifiers={modifiers}
                keyboardVisible={systemKeyboardVisible}
                onKey={sendKey}
                onToggleModifier={toggleMod}
                onPaste={() => void pasteClipboard()}
                onToggleKeyboard={toggleSystemKeyboard}
                onSendRaw={sendRawSequence}
                safeAreaBottom={false}
                onInteract={() => {
                  keypadInteractingRef.current = true;
                  window.setTimeout(() => {
                    keypadInteractingRef.current = false;
                  }, 300);
                }}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
