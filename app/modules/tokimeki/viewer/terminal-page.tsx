// /#t-<code> — TokiAPI Web 终端（relay-only，浏览器不接触 Session JWT）。
//
// 固定窗口会话（host 在 hello.capabilities.display.fixed 声明逻辑网格）：
// xterm 的 cols/rows 固定为 host 的网格，再用 CSS transform 等比缩放并居中到
// 浏览器可视区；绝不发送 resize 改变 host 的 PTY。非固定会话保持原来的
// fit + resize 直通行为（兼容旧 relay / 旧 host）。
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { flushSync } from "react-dom";
import type { Terminal } from "@xterm/xterm";
import {
  AlertTriangle,
  Clock,
  Columns2,
  Keyboard,
  Lock,
  Maximize2,
  Minimize2,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  Terminal as TerminalIcon,
} from "lucide-react";
import { useIsMobile, useMediaQuery } from "@/hooks/use-media-query";
import {
  buildWorkspaceImportUrl,
  formatExpiryBadge,
  writeWorkspaceHandoff,
} from "../workbench/handoff";
import {
  TokimekiViewerClient,
  type DisplayFixedSize,
  type ViewerMode,
  type ViewerState,
} from "./client";
import { computeFixedLayout } from "./display";
import {
  applyModifiersToInput,
  encodeTerminalKey,
  NO_MODIFIERS,
  toggleModifier,
  type ModifierId,
  type ModifierState,
  type TerminalKeyId,
} from "./keymap";
import { MobileKeypad } from "./mobile-keypad";
import {
  forgetPasscodeValue,
  readRememberedPasscode,
  rememberPasscode,
} from "./passcode-store";

interface AttachInfo {
  readonly session: string;
  readonly mode: ViewerMode;
  readonly passcodeRequired: boolean;
  readonly expiresAt?: string;
}

type Phase = "connecting" | "passcode" | "live" | "invalid-link" | "error";

const MIN_PASSCODE_LENGTH = 6;
const TEXT_ENCODER = new TextEncoder();
const FLOAT_BUTTON_CLASS =
  "flex size-10 items-center justify-center rounded-lg border border-border/90 bg-card/90 text-foreground/85 shadow-sm active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function codeFromHash(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith("#t-")) return null;
  const code = hash.slice(3);
  return code.length > 0 ? code : null;
}

export default function TerminalPage() {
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
  const [code, setCode] = useState<string | null>(() => codeFromHash());
  const [attachInfo, setAttachInfo] = useState<AttachInfo | null>(null);
  const [phase, setPhase] = useState<Phase>("connecting");
  const [viewerState, setViewerState] = useState<ViewerState>("connecting");
  const [hostOnline, setHostOnline] = useState(true);
  const [detail, setDetail] = useState<string | null>(null);
  const [passcode, setPasscode] = useState("");
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [fixedSize, setFixedSize] = useState<DisplayFixedSize | null>(null);
  const [fitScreen, setFitScreen] = useState(true);
  const [systemKeyboardVisible, setSystemKeyboardVisible] = useState(false);
  const [draft, setDraft] = useState("");
  const [modifiers, setModifiers] = useState<ModifierState>(NO_MODIFIERS);
  const [forcedLandscape, setForcedLandscape] = useState(false);
  const [desktopKeypadOpen, setDesktopKeypadOpen] = useState(false);
  const isCoarsePointer = useMediaQuery("(pointer: coarse)");
  const isLandscapeDevice = useMediaQuery("(orientation: landscape)");
  const isWideViewport = useMediaQuery("(min-width: 680px)");
  const isMobile = useIsMobile() || isCoarsePointer;
  const landscape = (isLandscapeDevice || forcedLandscape) && isWideViewport;

  useEffect(() => {
    // Rotating the device is the real landscape state; drop any manual override.
    if (isLandscapeDevice) setForcedLandscape(false);
  }, [isLandscapeDevice]);

  useEffect(() => {
    const onHashChange = () => {
      clientRef.current?.stop();
      clientRef.current = null;
      observerRef.current?.disconnect();
      observerRef.current = null;
      setCode(codeFromHash());
      startedRef.current = false;
      fixedRef.current = null;
      setFixedSize(null);
      setPhase("connecting");
      setAttachInfo(null);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (code === null) {
      setPhase("invalid-link");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/tokimeki/attach", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ code }),
        });
        if (cancelled) return;
        if (response.status === 410) {
          setPhase("invalid-link");
          return;
        }
        if (!response.ok) {
          setDetail("The server is temporarily unavailable");
          setPhase("error");
          return;
        }
        const body = (await response.json()) as AttachInfo;
        setAttachInfo(body);
      } catch {
        if (!cancelled) {
          setDetail("The server is temporarily unavailable");
          setPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  const begin = useCallback(
    async (info: AttachInfo, passcodeValue: string | null) => {
      if (startedRef.current) return;
      startedRef.current = true;
      const [{ Terminal: Xterm }, { FitAddon: XtermFitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      await import("@xterm/xterm/css/xterm.css");
      const host = hostRef.current;
      if (host === null) return;
      // A passcode retry re-enters this function; drop the previous terminal and
      // client so two xterm instances / sockets never stack.
      clientRef.current?.stop();
      clientRef.current = null;
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (layoutRafRef.current !== null) {
        cancelAnimationFrame(layoutRafRef.current);
        layoutRafRef.current = null;
      }
      terminalRef.current?.dispose();
      terminalRef.current = null;
      host.replaceChildren();
      // A previous fixed session may have left inline sizing/transform behind;
      // clear it so the legacy fit measures the viewport again.
      host.style.removeProperty("width");
      host.style.removeProperty("height");
      host.style.transform = "";
      fixedRef.current = null;
      fitScreenRef.current = true;
      relayoutRef.current = null;
      setFixedSize(null);
      setFitScreen(true);

      const terminal = new Xterm({
        cursorBlink: true,
        fontSize: 14,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        theme: { background: "#070b12", foreground: "#e2e8f0", cursor: "#38bdf8" },
        scrollback: 5000,
        convertEol: false,
      });
      const fit = new XtermFitAddon();
      terminal.loadAddon(fit);
      terminal.open(host);
      // Tapping the terminal also opens the native keyboard; surface the
      // buffered composer so both input paths show the same UI.
      terminal.textarea?.addEventListener("focus", () => setSystemKeyboardVisible(true));
      terminalRef.current = terminal;

      const relayout = (): void => {
        const viewport = viewportRef.current;
        if (viewport === null) return;
        const fixed = fixedRef.current;
        if (fixed === null) {
          // Legacy live-fit mode: the host follows the browser viewport.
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
        // Fixed mode: never call fit.fit() here. FitAddon would rewrite the
        // logical grid back to the browser viewport and undo an in-place
        // `display-size`. Only the legacy branch above may fit.
        if (terminal.cols !== fixed.cols || terminal.rows !== fixed.rows) {
          terminal.resize(fixed.cols, fixed.rows);
        }
        const screen = host.querySelector<HTMLElement>(".xterm-screen");
        if (screen === null) return;
        const width = screen.offsetWidth;
        const height = screen.offsetHeight;
        // Classic scrollbars take layout space inside `.xterm-viewport`; widen
        // the box so they never overlap the rightmost columns of the grid.
        const viewportEl = host.querySelector<HTMLElement>(".xterm-viewport");
        const scrollbar =
          viewportEl === null ? 0 : Math.max(0, viewportEl.offsetWidth - viewportEl.clientWidth);
        const boxWidth = width + scrollbar;
        const layout = computeFixedLayout(
          viewport.clientWidth,
          viewport.clientHeight,
          boxWidth,
          height,
        );
        if (layout === null) return;
        // Fit on: scale both axes. Fit off: fit height only so the grid can
        // overflow horizontally and pan without a vertical scrollbar.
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
        // Two frames: xterm updates the screen element inside its own rAF.
        layoutRafRef.current = requestAnimationFrame(() => {
          layoutRafRef.current = requestAnimationFrame(() => {
            layoutRafRef.current = null;
            relayout();
          });
        });
      };
      relayoutRef.current = scheduleRelayout;

      // Size the legacy grid before the first hello so the host gets cols/rows.
      const viewport = viewportRef.current;
      if (viewport !== null && viewport.clientWidth > 0 && viewport.clientHeight > 0) {
        fit.fit();
      }

      const client = new TokimekiViewerClient({
        code: code ?? "",
        session: info.session,
        mode: info.mode,
        passcode: passcodeValue,
        passcodeGate: passcodeValue !== null,
        initialSize: { cols: terminal.cols, rows: terminal.rows },
        onWrite: (bytes) => terminal.write(bytes),
        onSnapshot: (bytes) => {
          terminal.reset();
          terminal.write(bytes);
        },
        onAttachMeta: ({ expiresAt }) => {
          if (expiresAt !== undefined) {
            setAttachInfo((prev) => (prev === null ? prev : { ...prev, expiresAt }));
          }
        },
        onDisplay: ({ fixed }) => {
          const previous = fixedRef.current;
          const changed =
            previous === null || fixed === null
              ? previous !== fixed
              : previous.cols !== fixed.cols || previous.rows !== fixed.rows;
          fixedRef.current = fixed;
          setFixedSize(fixed);
          // Apply the grid synchronously: the client flushes buffered terminal
          // bytes immediately after this callback returns.
          if (fixed !== null && (terminal.cols !== fixed.cols || terminal.rows !== fixed.rows)) {
            terminal.resize(fixed.cols, fixed.rows);
          }
          if (changed) scheduleRelayout();
        },
        onState: (state, message) => {
          setViewerState(state);
          if (message !== undefined) setDetail(message);
          if (state === "live") setPhase("live");
          if (state === "invalid-link") setPhase("invalid-link");
          if (state === "failed") {
            setPhase("error");
            if (message !== undefined) setDetail(message);
          }
          if (state === "host-offline") {
            setPhase("live");
            setHostOnline(false);
          }
        },
        onHostOnline: (online) => setHostOnline(online),
        onPasscodeRequired: (message) => {
          if (code !== null) forgetPasscodeValue(code);
          setPasscode("");
          setPasscodeError(message);
          setPhase("passcode");
          startedRef.current = false;
        },
        onError: (message) => setDetail(message),
      });
      clientRef.current = client;
      terminal.onResize(() => scheduleRelayout());

      if (info.mode === "viewer") {
        terminal.onData((data) =>
          client.sendInput(
            TEXT_ENCODER.encode(applyModifiersToInput(data, modifiersRef.current)),
          ),
        );
        const observer = new ResizeObserver(() => scheduleRelayout());
        if (viewport !== null) observer.observe(viewport);
        observerRef.current = observer;
      } else if (viewport !== null) {
        const observer = new ResizeObserver(() => scheduleRelayout());
        observer.observe(viewport);
        observerRef.current = observer;
      }
      scheduleRelayout();
      client.start();
    },
    [code],
  );

  useEffect(() => {
    if (attachInfo === null) return;
    const remembered = code === null ? null : readRememberedPasscode(code);
    if (
      remembered !== null &&
      remembered.value !== null &&
      (attachInfo.passcodeRequired || remembered.needed)
    ) {
      setPasscode(remembered.value);
      setPhase("connecting");
      void begin(attachInfo, remembered.value);
      return;
    }
    if (attachInfo.passcodeRequired) {
      setPhase("passcode");
      return;
    }
    setPhase("connecting");
    void begin(attachInfo, null);
  }, [attachInfo, begin, code]);

  useEffect(
    () => () => {
      clientRef.current?.stop();
      clientRef.current = null;
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (layoutRafRef.current !== null) {
        cancelAnimationFrame(layoutRafRef.current);
        layoutRafRef.current = null;
      }
      relayoutRef.current = null;
      terminalRef.current?.dispose();
      terminalRef.current = null;
    },
    [],
  );

  const sendKey = (id: TerminalKeyId): void => {
    clientRef.current?.sendInput(
      TEXT_ENCODER.encode(encodeTerminalKey(id, modifiersRef.current)),
    );
  };

  const sendRawSequence = (sequence: string): void => {
    clientRef.current?.sendInput(TEXT_ENCODER.encode(sequence));
  };

  const toggleMod = (id: ModifierId): void => {
    setModifiers((previous) => {
      const next = toggleModifier(previous, id);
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
      // Permission denied or no clipboard: the native paste menu still works.
    }
  };

  /**
   * Grow the composer to its content. CSS `max-height` is the only cap (the
   * inline height may exceed it; the browser clamps and scrolls internally),
   * and the border is added back because `scrollHeight` excludes it.
   */
  const resizeComposer = (element: HTMLTextAreaElement): void => {
    element.style.height = "auto";
    const border = element.offsetHeight - element.clientHeight;
    element.style.height = `${element.scrollHeight + border}px`;
  };

  /** Put the caret and the internal scroll at the end of the draft. */
  const revealComposerEnd = (element: HTMLTextAreaElement): void => {
    const end = element.value.length;
    element.setSelectionRange(end, end);
    element.scrollTop = element.scrollHeight;
  };

  const showSystemKeyboard = (): void => {
    // Mount the composer synchronously inside the tap gesture, then focus it;
    // Safari only opens the native keyboard for focus inside a user gesture.
    flushSync(() => setSystemKeyboardVisible(true));
    const composer = composerRef.current;
    if (composer === null) return;
    resizeComposer(composer);
    composer.focus();
    // A remount loses the textarea's native selection/scroll state: focus puts
    // the caret at offset 0, so the tail of a multi-line draft stays hidden
    // behind the composer's max-height. Restore the end explicitly.
    revealComposerEnd(composer);
    // The soft keyboard may resize the viewport right after focus; re-measure
    // once the layout settles so the height matches the focused state.
    requestAnimationFrame(() => {
      const current = composerRef.current;
      if (current === null || document.activeElement !== current) return;
      resizeComposer(current);
      revealComposerEnd(current);
    });
  };

  const hideSystemKeyboard = (): void => {
    setSystemKeyboardVisible(false);
    composerRef.current?.blur();
    terminalRef.current?.blur();
  };

  const toggleSystemKeyboard = (): void => {
    if (systemKeyboardVisible) hideSystemKeyboard();
    else showSystemKeyboard();
  };

  const sendDraft = (): void => {
    if (draft.trim().length === 0) return;
    // Composer text is literal multi-character passthrough; the Ctrl/Alt/Shift
    // latches apply to keypad keys and direct xterm input, not to typed draft text.
    // Textarea newlines become Enter; a final Enter runs the last line.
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

  const toggleOrientation = (): void => {
    const next = !forcedLandscape;
    setForcedLandscape(next);
    if (typeof screen === "undefined") return;
    // Best-effort device rotation; the keypad layout switches regardless.
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    };
    try {
      if (next) {
        const locked = orientation.lock?.("landscape");
        if (locked !== undefined) void locked.catch(() => {});
      } else {
        orientation.unlock?.();
      }
    } catch {
      // Unsupported or blocked (e.g. iOS): keep the manual layout.
    }
  };

  const submitPasscode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (attachInfo === null) return;
    const value = passcode.trim();
    if (value.length < MIN_PASSCODE_LENGTH) {
      setPasscodeError("Passcode must be at least 6 characters");
      return;
    }
    if (code !== null) rememberPasscode(code, value);
    setPasscodeError(null);
    setPhase("connecting");
    void begin(attachInfo, value);
  };

  const handoffToWorkspace = (): void => {
    if (code === null) return;
    writeWorkspaceHandoff({
      code,
      ...(attachInfo !== null
        ? {
            session: attachInfo.session,
            mode: attachInfo.mode,
            passcodeRequired: attachInfo.passcodeRequired,
            ...(attachInfo.expiresAt !== undefined ? { expiresAt: attachInfo.expiresAt } : {}),
          }
        : {}),
    });
  };

  const expiry = formatExpiryBadge(attachInfo?.expiresAt);

  if (phase === "invalid-link") {
    return (
      <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-[hsl(222_47%_7%)] px-3">
          <a
            href="/tokimeki"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground hover:text-primary"
          >
            <span className="flex size-6 items-center justify-center rounded-md bg-brand/15 text-brand">
              <TerminalIcon className="size-3.5" aria-hidden="true" />
            </span>
            <span>Tokimeki</span>
          </a>
          <a
            href="/tokimeki"
            aria-label="Workspace"
            title="Workspace"
            className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-foreground hover:bg-muted"
          >
            <Columns2 className="size-3.5" aria-hidden="true" />
          </a>
        </header>
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6 text-center shadow-sm">
            <div className="mx-auto flex size-10 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <AlertTriangle className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-semibold text-foreground">
                This link is invalid or has expired
              </h1>
              <p className="text-sm text-muted-foreground">
                Ask the host to create a new share link. Links are shown only once.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <a
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                href="/tokimeki"
              >
                <Columns2 className="size-3.5" aria-hidden="true" />
                Open Workspace
              </a>
              <a
                className="inline-flex h-9 items-center rounded-md px-3 text-xs text-muted-foreground hover:text-foreground"
                href="/"
              >
                Back to TokiAPI
              </a>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (phase === "passcode") {
    return (
      <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-[hsl(222_47%_7%)] px-3">
          <a
            href="/tokimeki"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground hover:text-primary"
          >
            <span className="flex size-6 items-center justify-center rounded-md bg-brand/15 text-brand">
              <TerminalIcon className="size-3.5" aria-hidden="true" />
            </span>
            <span>Tokimeki</span>
          </a>
          {code === null ? null : (
            <a
              href={buildWorkspaceImportUrl(code)}
              onClick={handoffToWorkspace}
              aria-label="Open in Workspace"
              title="Open in Workspace"
              className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-foreground hover:bg-muted"
            >
              <Columns2 className="size-3.5" aria-hidden="true" />
            </a>
          )}
        </header>
        <div className="flex flex-1 items-center justify-center p-6">
          <form
            onSubmit={submitPasscode}
            className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-card p-6 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <Lock className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-foreground">
                  Session passcode required
                </h1>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {attachInfo === null ? "Loading…" : attachInfo.session}
                </p>
              </div>
            </div>
            {passcodeError === null ? null : (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {passcodeError}
              </p>
            )}
            {/* Keep this at >=16px (text-base): iOS WebKit auto-zooms the visual
                viewport when a focused field computes below 16px, and the zoom
                survives blur/submit — the following live view would stay clipped. */}
            <input
              type="password"
              autoComplete="off"
              aria-label="Session passcode"
              value={passcode}
              onChange={(event) => setPasscode(event.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/40"
              placeholder="Passcode"
            />
            <div className="flex items-start gap-2 rounded-lg border border-border/80 bg-background/60 px-3 py-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>
                Remembered for this tab only, so a refresh reconnects without asking again and
                never persists to TokiAPI.
              </span>
            </div>
            <button
              type="submit"
              className="h-10 w-full rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Connect
            </button>
          </form>
        </div>
      </main>
    );
  }

  const showOverlay = viewerState !== "live" || !hostOnline || phase === "error";
  const showInteractiveKeypad =
    attachInfo?.mode !== "listener" && (isMobile || desktopKeypadOpen);

  return (
    <main className="relative flex h-[100dvh] flex-col overflow-hidden bg-[#070b12] text-foreground">
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-[hsl(222_47%_7%)] px-3 text-xs text-muted-foreground">
        <div className="flex min-w-0 items-center gap-2">
          <a
            href="/tokimeki"
            aria-label="Tokimeki home"
            className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand/15 text-brand hover:bg-brand/25"
          >
            <TerminalIcon className="size-3.5" aria-hidden="true" />
          </a>
          <span
            className={`size-2 shrink-0 rounded-full ${
              hostOnline && viewerState === "live"
                ? "bg-emerald-400"
                : hostOnline
                  ? "bg-amber-400 animate-pulse"
                  : "bg-slate-500"
            }`}
            aria-hidden="true"
          />
          <span className="truncate font-mono text-xs font-medium text-foreground">
            {attachInfo?.session ?? "tokimeki"}
          </span>
          <span className="hidden shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground sm:inline-block">
            {attachInfo?.mode ?? "viewer"} /{" "}
            {hostOnline ? (viewerState === "live" ? "live" : viewerState) : "host offline"}
          </span>
          {expiry && (
            <span
              title={expiry.title}
              className={`hidden shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono text-xs sm:inline-flex ${
                expiry.expired
                  ? "bg-destructive/15 text-destructive"
                  : expiry.soon
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-muted text-muted-foreground"
              }`}
            >
              <Clock className="size-3" aria-hidden="true" />
              <span>{expiry.label}</span>
            </span>
          )}
          <span className="sr-only sm:hidden">
            {attachInfo?.mode ?? "viewer"} /{" "}
            {hostOnline ? (viewerState === "live" ? "live" : viewerState) : "host offline"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {fixedSize === null ? null : (
            <span className="hidden rounded-sm border border-border/80 bg-card px-1.5 py-0.5 font-mono text-xs text-muted-foreground md:inline-block">
              {fixedSize.cols}×{fixedSize.rows}
            </span>
          )}
          {!isMobile && attachInfo?.mode !== "listener" && (
            <button
              type="button"
              onClick={() => setDesktopKeypadOpen((v) => !v)}
              aria-pressed={desktopKeypadOpen}
              aria-label="Toggle Agent keypad"
              title="Toggle Agent keypad"
              className={`inline-flex size-8 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                desktopKeypadOpen
                  ? "border-primary/50 bg-primary/15 text-primary"
                  : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Keyboard className="size-3.5" aria-hidden="true" />
            </button>
          )}
          {code === null ? null : (
            <a
              href={buildWorkspaceImportUrl(code)}
              onClick={handoffToWorkspace}
              aria-label="Open in Workspace"
              title="Open in Workspace"
              className="inline-flex size-8 items-center justify-center rounded-md border border-primary/40 bg-primary/10 text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Columns2 className="size-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </header>
      <div ref={viewportRef} className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={scrollRef}
          className={`absolute inset-0 ${
            fitScreen
              ? "flex items-center justify-center overflow-hidden"
              : "overflow-x-auto overflow-y-hidden"
          }`}
        >
          <div ref={sizerRef} className="relative h-full w-full shrink-0 overflow-hidden">
            <div
              ref={hostRef}
              className="absolute left-0 top-0 h-full w-full origin-top-left overflow-hidden"
            />
          </div>
        </div>
        {showOverlay ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#070b12]/75 text-center text-foreground">
            <div className="pointer-events-auto max-w-md space-y-3 rounded-xl border border-border bg-card/95 p-6 shadow-sm">
              <p role="status" aria-live="polite" className="text-base font-medium">
                {phase === "error"
                  ? "Connection failed"
                  : hostOnline
                    ? viewerState === "connecting"
                      ? "Connecting…"
                      : viewerState === "reconnecting"
                        ? "Reconnecting…"
                        : "Waiting for host…"
                    : "Host is offline"}
              </p>
              {detail === null ? null : <p className="text-xs text-muted-foreground">{detail}</p>}
              {phase === "error" ? (
                <div className="flex items-center justify-center gap-2 pt-1">
                  <a
                    className="inline-flex h-8 items-center rounded-md border border-border bg-background px-3 text-xs text-foreground hover:bg-muted"
                    href="/tokimeki"
                  >
                    Workspace
                  </a>
                  <a
                    className="inline-flex h-8 items-center rounded-md px-3 text-xs text-muted-foreground hover:text-foreground"
                    href="/"
                  >
                    Back to TokiAPI
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        {fixedSize !== null ? (
          <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-2">
            {isMobile && (!isLandscapeDevice || forcedLandscape) ? (
              <button
                type="button"
                onClick={toggleOrientation}
                onPointerDown={(event) => event.preventDefault()}
                aria-label={forcedLandscape ? "Switch to portrait" : "Switch to landscape"}
                title={forcedLandscape ? "Switch to portrait" : "Switch to landscape"}
                className={FLOAT_BUTTON_CLASS}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={toggleFitScreen}
              onPointerDown={(event) => event.preventDefault()}
              aria-label={fitScreen ? "Disable fit to screen" : "Fit to screen"}
              title={fitScreen ? "Disable fit to screen" : "Fit to screen"}
              aria-pressed={fitScreen}
              className={`${FLOAT_BUTTON_CLASS} ${fitScreen ? "border-primary/50 text-primary" : ""}`}
            >
              {fitScreen ? (
                <Minimize2 className="size-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
        ) : null}
      </div>
      {showInteractiveKeypad ? (
        <>
          {systemKeyboardVisible ? (
            <div className="shrink-0 border-t border-border/80 bg-[hsl(222_47%_6%)] px-1.5 pt-1.5">
              <div className="flex items-end gap-1.5">
                <textarea
                  ref={composerRef}
                  rows={1}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    resizeComposer(event.currentTarget);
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
                  placeholder="Type prompt or command, then send (adds Enter)"
                  aria-label="Terminal input buffer"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  // >=16px (text-base) prevents the iOS focus auto-zoom; min-w-0
                  // keeps the fixed-size Send button inside the composer row.
                  className="max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-md border border-input bg-card px-3 py-2 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
                />
                <button
                  type="button"
                  aria-label="Send buffered input"
                  title="Send buffered input"
                  disabled={draft.trim().length === 0}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    sendDraft();
                  }}
                  className="flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-md bg-primary text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SendHorizontal className="size-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
          <MobileKeypad
            layout={landscape ? "landscape" : "portrait"}
            modifiers={modifiers}
            keyboardVisible={systemKeyboardVisible}
            onKey={sendKey}
            onToggleModifier={toggleMod}
            onPaste={() => void pasteClipboard()}
            onToggleKeyboard={toggleSystemKeyboard}
            onSendRaw={sendRawSequence}
            onInteract={() => {
              keypadInteractingRef.current = true;
              window.setTimeout(() => {
                keypadInteractingRef.current = false;
              }, 300);
            }}
          />
        </>
      ) : null}
    </main>
  );
}

