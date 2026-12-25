// 右侧分屏中的单个终端窗格（Phase 1 高保真交互式 Mock，Phase 2 可直接替换为真实 xterm+WS 实例）。
// 复用与 /#t-<code> 完全一致的 MobileKeypad（含标准按键清单 + 面向 agy / Claude Code / Codex 的 Agent 快捷条）。
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Clock,
  CornerDownLeft,
  Eye,
  GitFork,
  Keyboard,
  Lock,
  Maximize2,
  Plug,
  Plus,
  Power,
  SendHorizontal,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  NO_MODIFIERS,
  toggleModifier,
  type ModifierId,
  type ModifierState,
  type TerminalKeyId,
} from "../../viewer/keymap";
import { MobileKeypad } from "../../viewer/mobile-keypad";
import { formatExpiryBadge } from "../handoff";
import type { LocalSessionItem, PaneSlot, TerminalLine } from "../types";

interface TerminalPaneMockProps {
  readonly slot: PaneSlot;
  readonly slotTag?: string;
  readonly session: LocalSessionItem | null;
  readonly lines: readonly TerminalLine[];
  readonly focused: boolean;
  readonly canExpandToSingle: boolean;
  readonly isTouchDevice: boolean;
  readonly availableSessions: readonly LocalSessionItem[];
  readonly onFocus: () => void;
  readonly onExpandToSingle: () => void;
  readonly onClosePane: () => void;
  readonly onToggleConnection: (sessionId: string) => void;
  readonly onUnlockPasscode: (sessionId: string) => void;
  readonly onRequestSpawnShell: (session: LocalSessionItem) => void;
  readonly onRunCommand: (sessionId: string, command: string) => void;
  readonly onPickSession: (sessionId: string) => void;
  readonly onOpenAttach?: () => void;
  readonly onOpenHost?: () => void;
  readonly onLoadDemo?: () => void;
}

const TONE_CLASS: Record<TerminalLine["tone"], string> = {
  default: "text-slate-200",
  prompt: "text-sky-300 font-medium",
  muted: "text-slate-400",
  success: "text-emerald-400",
  info: "text-cyan-300",
  warn: "text-amber-300",
  error: "text-rose-400",
};

function StatusDot({ status }: { readonly status: LocalSessionItem["status"] }) {
  return (
    <span
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        status === "live" && "bg-emerald-400",
        status === "connecting" && "bg-amber-400 animate-pulse",
        status === "passcode-locked" && "bg-amber-400",
        status === "offline" && "bg-slate-500",
      )}
      aria-hidden="true"
    />
  );
}

export function TerminalPaneMock({
  slot,
  slotTag,
  session,
  lines,
  focused,
  canExpandToSingle,
  isTouchDevice,
  availableSessions,
  onFocus,
  onExpandToSingle,
  onClosePane,
  onToggleConnection,
  onUnlockPasscode,
  onRequestSpawnShell,
  onRunCommand,
  onPickSession,
  onOpenAttach,
  onOpenHost,
  onLoadDemo,
}: TerminalPaneMockProps) {
  const [command, setCommand] = useState("");
  const [passcodeDraft, setPasscodeDraft] = useState("");
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [modifiers, setModifiers] = useState<ModifierState>(NO_MODIFIERS);
  const [desktopKeypadPreview, setDesktopKeypadPreview] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [paneWide, setPaneWide] = useState(false);
  const paneRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = paneRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setPaneWide(el.clientWidth >= 680);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [session?.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines.length, session?.id]);

  const handleCommandSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!session || session.mode === "listener" || session.status !== "live") return;
    onRunCommand(session.id, command);
    setCommand("");
  };

  const handlePasscodeSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!session) return;
    if (passcodeDraft.trim().length < 6) {
      setPasscodeError("Enter at least 6 characters (mock accepts any >=6 chars).");
      return;
    }
    setPasscodeError(null);
    setPasscodeDraft("");
    onUnlockPasscode(session.id);
  };

  const handleKeypadKey = (id: TerminalKeyId) => {
    if (!session || session.mode === "listener" || session.status !== "live") return;
    if (id === "enter") {
      onRunCommand(session.id, command);
      setCommand("");
      return;
    }
    if (id === "tab" && modifiers.shift) {
      onRunCommand(session.id, "[Shift+Tab] cycle agent mode");
      return;
    }
    const labelMap: Record<TerminalKeyId, string> = {
      escape: "[ESC]",
      tab: "[TAB]",
      enter: "",
      backspace: "[BS]",
      arrowUp: "[↑]",
      arrowDown: "[↓]",
      arrowLeft: "[←]",
      arrowRight: "[→]",
    };
    const modPrefix = [
      modifiers.ctrl ? "Ctrl+" : "",
      modifiers.alt ? "Alt+" : "",
      modifiers.shift ? "Shift+" : "",
    ].join("");
    onRunCommand(session.id, `${modPrefix}${labelMap[id]}`);
  };

  const handleKeypadRaw = (sequence: string, displayLabel?: string) => {
    if (!session || session.mode === "listener" || session.status !== "live") return;
    // 前缀类快捷键（@ / !）直接填入输入框便于继续键入，其余立即执行
    if (sequence === "@" || sequence === "!") {
      setCommand((prev) => `${prev}${sequence}`);
      inputRef.current?.focus();
      return;
    }
    onRunCommand(session.id, displayLabel ?? sequence.replace(/\r/g, ""));
  };

  const handleKeypadPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.length > 0) {
        setCommand((prev) => `${prev}${text}`);
        inputRef.current?.focus();
      }
    } catch {
      // Clipboard unavailable in insecure context or denied
    }
  };

  const handleToggleModifier = (id: ModifierId) => {
    setModifiers((prev) => toggleModifier(prev, id));
  };

  // 空窗格引导态：支持从左侧拖入，或直接点击选择当前工作区任意 session
  if (session === null) {
    return (
      <div
        onClick={onFocus}
        className={cn(
          "flex h-full min-h-0 flex-col items-center justify-center rounded-lg border border-dashed bg-[#070b12] p-4 text-center transition-colors",
          focused ? "border-primary/60" : "border-border/80",
        )}
      >
        <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
          <Terminal className="size-4" aria-hidden="true" />
        </div>
        <h3 className="mt-2.5 text-xs font-medium text-foreground">
          {availableSessions.length === 0
            ? "No active sessions"
            : `Empty pane (${slotTag ?? slot.toUpperCase()})`}
        </h3>
        {availableSessions.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
            {availableSessions.slice(0, 4).map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => onPickSession(candidate.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-foreground hover:border-primary/60 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <StatusDot status={candidate.status} />
                <span className="max-w-[140px] truncate">{candidate.label}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {onOpenAttach && (
              <Button type="button" size="sm" onClick={onOpenAttach}>
                <Plus className="mr-1 size-3.5" aria-hidden="true" />
                Attach
              </Button>
            )}
            {onOpenHost && (
              <Button type="button" size="sm" variant="outline" onClick={onOpenHost}>
                <Terminal className="mr-1 size-3.5" aria-hidden="true" />
                Host
              </Button>
            )}
            {onLoadDemo && (
              <Button type="button" size="sm" variant="outline" onClick={onLoadDemo}>
                <Sparkles className="mr-1 size-3.5 text-primary" aria-hidden="true" />
                Demo
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  const expiry = formatExpiryBadge(session.expiresAt);
  const canSpawn =
    session.status === "live" && session.mode === "viewer" && session.supportsSpawn;
  const showKeypad =
    session.mode === "viewer" &&
    session.status === "live" &&
    focused &&
    (isTouchDevice || desktopKeypadPreview);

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
      {/* 窗格顶栏 */}
      <header className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border/80 bg-[hsl(222_44%_10%)] px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {slotTag && (
            <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              {slotTag}
            </span>
          )}
          <StatusDot status={session.status} />
          <span className="truncate text-xs font-medium text-foreground">
            {session.label}
          </span>
          <span className="hidden truncate font-mono text-[11px] text-muted-foreground xl:inline">
            {session.sessionSlug}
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
                  : !session.supportsSpawn
                    ? "Host does not support spawn-shell"
                    : "Connect session first"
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
            title={session.status === "live" ? "Disconnect" : "Reconnect"}
            aria-label={session.status === "live" ? "Disconnect" : "Reconnect"}
            className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {session.status === "live" ? (
              <Power className="size-3.5" />
            ) : (
              <Plug className="size-3.5 text-emerald-400" />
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

      {/* 主终端内容区 */}
      {session.status === "passcode-locked" ? (
        <div className="flex flex-1 flex-col items-center justify-center p-4">
          <div className="w-full max-w-xs space-y-3 rounded-lg border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Lock className="size-4 text-amber-400" aria-hidden="true" />
              <span>Passcode required</span>
            </div>
            <p className="text-xs text-muted-foreground">
              This host requires a passcode. It stays in memory for this tab only and is never
              saved to localStorage or sent to TokiAPI.
            </p>
            <form onSubmit={handlePasscodeSubmit} className="space-y-2.5">
              <Input
                type="password"
                value={passcodeDraft}
                onChange={(e) => {
                  setPasscodeDraft(e.target.value);
                  if (passcodeError) setPasscodeError(null);
                }}
                placeholder="Enter passcode (mock: 123456)"
                className="text-base sm:text-sm"
              />
              {passcodeError !== null && (
                <p className="text-xs text-destructive">{passcodeError}</p>
              )}
              <Button type="submit" size="sm" className="w-full">
                Unlock session
              </Button>
            </form>
          </div>
        </div>
      ) : session.status === "offline" ? (
        <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
          <p className="text-sm font-medium text-foreground">Session disconnected</p>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            Host <span className="font-mono">{session.sessionSlug}</span> is currently offline or
            detached locally.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-3"
            onClick={() => onToggleConnection(session.id)}
          >
            <Plug className="mr-1.5 size-3.5" />
            Reconnect
          </Button>
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            onClick={() => inputRef.current?.focus()}
            className="flex-1 cursor-text overflow-y-auto px-3 py-2.5 font-mono text-[13px] leading-relaxed selection:bg-primary/30"
          >
            {lines.map((line) => (
              <div
                key={line.id}
                className={cn("whitespace-pre-wrap break-words", TONE_CLASS[line.tone])}
              >
                {line.text}
              </div>
            ))}
          </div>

          {/* 交互输入条 */}
          {session.mode === "viewer" && (
            <div className="shrink-0 border-t border-border/80 bg-[hsl(222_47%_8%)] px-2.5 py-1.5">
              <form onSubmit={handleCommandSubmit} className="flex items-center gap-1.5">
                <span
                  className="select-none font-mono text-xs text-primary"
                  aria-hidden="true"
                >
                  {session.shellKind === "claude" ||
                  session.shellKind === "codex" ||
                  session.shellKind === "agy"
                    ? ">"
                    : "$"}
                </span>
                <input
                  ref={inputRef}
                  type="text"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="Type command (/plan, /compact, help, ls)…"
                  aria-label={`Command input for ${session.label}`}
                  className="min-w-0 flex-1 bg-transparent font-mono text-base text-foreground placeholder:text-muted-foreground/70 focus:outline-none sm:text-[13px]"
                />
                {!isTouchDevice && (
                  <button
                    type="button"
                    onClick={() => {
                      onFocus();
                      setDesktopKeypadPreview((v) => !v);
                    }}
                    aria-pressed={desktopKeypadPreview}
                    aria-label="Toggle Agent keypad"
                    title="Toggle Agent keypad"
                    className={cn(
                      "inline-flex size-7 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      desktopKeypadPreview
                        ? "border-primary/50 bg-primary/15 text-primary"
                        : "border-border/70 bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Keyboard className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Send command"
                  title="Send"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary hover:bg-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SendHorizontal className="size-3.5 sm:hidden" />
                  <CornerDownLeft className="hidden size-3.5 sm:inline" />
                </button>
              </form>
            </div>
          )}

          {/* 统一的 Agent 快捷按键栏（触屏端自动展示，桌面端可点键盘图标预览/使用） */}
          {showKeypad && (
            <MobileKeypad
              layout={paneWide ? "landscape" : "portrait"}
              modifiers={modifiers}
              keyboardVisible={keyboardOpen}
              onKey={handleKeypadKey}
              onToggleModifier={handleToggleModifier}
              onPaste={() => void handleKeypadPaste()}
              onToggleKeyboard={() => {
                setKeyboardOpen((v) => {
                  const next = !v;
                  if (next) inputRef.current?.focus();
                  else inputRef.current?.blur();
                  return next;
                });
              }}
              onInteract={onFocus}
              onSendRaw={handleKeypadRaw}
              safeAreaBottom={false}
            />
          )}
        </>
      )}
    </section>
  );
}
