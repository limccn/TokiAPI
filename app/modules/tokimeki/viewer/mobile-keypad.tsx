// Unified tactile terminal & Agent CLI keydeck (shared by /#t-<code> and /tokimeki/workspace).
// - Preserves all 12 original /#t-xxx terminal keys (Esc, Tab, Ctrl, Alt, Shift, arrows, Enter, Paste, Keyboard).
// - Adds 12 Agent CLI quick keys + 8 Slash commands tailored for Antigravity (agy), Claude Code, and Codex.
// - Every key across all layers shares identical h-11 (>=44px) dark slate keycap styling with zero scrollbars.
import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { Keyboard, KeyboardOff, Slash, Sparkles, Terminal } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  AGENT_QUICK_ACTIONS,
  AGENT_SLASH_COMMANDS,
  type AgentQuickAction,
  type ModifierId,
  type ModifierState,
  type TerminalKeyId,
} from "./keymap";

type KeypadItem =
  | { readonly kind: "key"; readonly id: TerminalKeyId; readonly label: string }
  | { readonly kind: "modifier"; readonly id: ModifierId; readonly label: string }
  | { readonly kind: "paste"; readonly label: string }
  | { readonly kind: "keyboard" };

type PortraitLayer = "keys" | "agent" | "slash";

// Portrait: two rows of six (original /#t-xxx key inventory preserved).
const PORTRAIT_KEYPAD: readonly KeypadItem[] = [
  { kind: "key", id: "escape", label: "Esc" },
  { kind: "key", id: "tab", label: "Tab" },
  { kind: "modifier", id: "ctrl", label: "Ctrl" },
  { kind: "key", id: "arrowUp", label: "↑" },
  { kind: "modifier", id: "shift", label: "Shift" },
  { kind: "keyboard" },
  { kind: "modifier", id: "alt", label: "Alt" },
  { kind: "paste", label: "Paste" },
  { kind: "key", id: "arrowLeft", label: "←" },
  { kind: "key", id: "arrowDown", label: "↓" },
  { kind: "key", id: "arrowRight", label: "→" },
  { kind: "key", id: "enter", label: "Enter" },
];

// Landscape: one row of twelve (original /#t-xxx key inventory preserved).
const LANDSCAPE_KEYPAD: readonly KeypadItem[] = [
  { kind: "key", id: "escape", label: "Esc" },
  { kind: "key", id: "tab", label: "Tab" },
  { kind: "modifier", id: "ctrl", label: "Ctrl" },
  { kind: "modifier", id: "alt", label: "Alt" },
  { kind: "modifier", id: "shift", label: "Shift" },
  { kind: "key", id: "arrowLeft", label: "←" },
  { kind: "key", id: "arrowUp", label: "↑" },
  { kind: "key", id: "arrowDown", label: "↓" },
  { kind: "key", id: "arrowRight", label: "→" },
  { kind: "key", id: "enter", label: "Enter" },
  { kind: "paste", label: "Paste" },
  { kind: "keyboard" },
];

// Single unified keycap surface for every key across Keys, Agent, and Slash layers.
const KEYCAP_BASE =
  "flex h-11 min-w-0 touch-manipulation select-none items-center justify-center rounded-lg border text-[13px] font-medium transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const KEYCAP_IDLE =
  "border-border/80 bg-card text-foreground shadow-[inset_0_-1px_0_rgba(0,0,0,0.35)] hover:border-border hover:bg-muted/80 active:bg-muted";
const KEYCAP_ACTIVE =
  "border-primary bg-primary text-primary-foreground shadow-none";

function agentInkClass(tone: AgentQuickAction["tone"]): string {
  if (tone === "accent") return "text-primary";
  if (tone === "danger") return "text-rose-400";
  if (tone === "confirm") return "text-emerald-400";
  return "text-foreground";
}

function keyAriaLabel(item: KeypadItem, keyboardVisible: boolean): string {
  if (item.kind === "key") {
    if (item.id === "arrowUp") return "Arrow up";
    if (item.id === "arrowDown") return "Arrow down";
    if (item.id === "arrowLeft") return "Arrow left";
    if (item.id === "arrowRight") return "Arrow right";
    if (item.id === "escape") return "Escape";
    if (item.id === "tab") return "Tab";
    if (item.id === "enter") return "Enter";
    return item.label;
  }
  if (item.kind === "modifier") return item.label;
  if (item.kind === "paste") return "Paste";
  return keyboardVisible ? "Hide system keyboard" : "Show system keyboard";
}

export interface MobileKeypadProps {
  readonly layout: "portrait" | "landscape";
  readonly modifiers: ModifierState;
  readonly keyboardVisible: boolean;
  readonly onKey: (id: TerminalKeyId) => void;
  readonly onToggleModifier: (id: ModifierId) => void;
  readonly onPaste: () => void;
  readonly onToggleKeyboard: () => void;
  readonly onInteract: () => void;
  /** Sends raw Agent shortcut sequences (⇧Tab, ^C, 1↵, /plan↵). Optional for backward compatibility. */
  readonly onSendRaw?: (sequence: string, displayLabel?: string) => void;
  /** Whether to apply bottom safe-area inset padding (false when embedded in split panes). */
  readonly safeAreaBottom?: boolean;
}

export function MobileKeypad({
  layout,
  modifiers,
  keyboardVisible,
  onKey,
  onToggleModifier,
  onPaste,
  onToggleKeyboard,
  onInteract,
  onSendRaw,
  safeAreaBottom = true,
}: MobileKeypadProps) {
  const [portraitLayer, setPortraitLayer] = useState<PortraitLayer>("keys");
  const [landscapeSlashOpen, setLandscapeSlashOpen] = useState(false);

  const items = layout === "landscape" ? LANDSCAPE_KEYPAD : PORTRAIT_KEYPAD;

  const handlePointerDown =
    (item: KeypadItem) => (event: ReactPointerEvent<HTMLButtonElement>) => {
      // Keep the composer alive when a keypad tap blurs the textarea.
      onInteract();
      // Paste needs a real click gesture for the Clipboard API.
      if (item.kind === "paste") return;
      event.preventDefault();
      if (item.kind === "key") onKey(item.id);
      else if (item.kind === "modifier") onToggleModifier(item.id);
      else onToggleKeyboard();
    };

  const handleRawPointerDown =
    (sequence: string, displayLabel?: string) =>
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      onInteract();
      event.preventDefault();
      onSendRaw?.(sequence, displayLabel);
    };

  const renderStandardKeys = () => (
    <div
      className={cn(
        "grid gap-1.5",
        layout === "landscape" ? "grid-cols-12" : "grid-cols-6",
      )}
    >
      {items.map((item) => {
        const activeModifier = item.kind === "modifier" && modifiers[item.id];
        const activeKeyboard = item.kind === "keyboard" && keyboardVisible;
        const label = item.kind === "keyboard" ? "" : item.label;
        const itemKey =
          item.kind === "key" || item.kind === "modifier" ? item.id : item.kind;
        const ariaLabel = keyAriaLabel(item, keyboardVisible);
        return (
          <button
            key={`${item.kind}-${itemKey}`}
            type="button"
            aria-label={ariaLabel}
            title={ariaLabel}
            aria-pressed={
              item.kind === "modifier"
                ? activeModifier
                : item.kind === "keyboard"
                  ? keyboardVisible
                  : undefined
            }
            className={cn(
              KEYCAP_BASE,
              activeModifier || activeKeyboard ? KEYCAP_ACTIVE : KEYCAP_IDLE,
            )}
            onPointerDown={handlePointerDown(item)}
            onClick={item.kind === "paste" ? onPaste : undefined}
          >
            {item.kind === "keyboard" ? (
              keyboardVisible ? (
                <KeyboardOff className="size-4" aria-hidden="true" />
              ) : (
                <Keyboard className="size-4" aria-hidden="true" />
              )
            ) : (
              label
            )}
          </button>
        );
      })}
    </div>
  );

  const renderAgentKeys = () => (
    <div
      aria-label="Agent quick actions"
      className={cn(
        "grid gap-1.5",
        layout === "landscape" ? "grid-cols-12" : "grid-cols-6",
      )}
    >
      {AGENT_QUICK_ACTIONS.map((action) => (
        <button
          key={action.id}
          type="button"
          title={action.title}
          aria-label={action.title}
          onPointerDown={handleRawPointerDown(action.sequence, action.mockCommand)}
          className={cn(KEYCAP_BASE, KEYCAP_IDLE, "font-mono", agentInkClass(action.tone))}
        >
          {action.label}
        </button>
      ))}
    </div>
  );

  const renderSlashKeys = () => (
    <div
      aria-label="Agent slash commands"
      className={cn(
        "grid gap-1.5",
        layout === "landscape" ? "grid-cols-8" : "grid-cols-4",
      )}
    >
      {AGENT_SLASH_COMMANDS.map((cmd) => (
        <button
          key={cmd.id}
          type="button"
          title={`${cmd.command} — ${cmd.hint}`}
          aria-label={`${cmd.command} (${cmd.hint})`}
          onPointerDown={(event) => {
            onInteract();
            event.preventDefault();
            onSendRaw?.(`${cmd.command}\r`, cmd.command);
            if (layout === "landscape") setLandscapeSlashOpen(false);
          }}
          className={cn(KEYCAP_BASE, KEYCAP_IDLE, "font-mono text-primary")}
        >
          {cmd.command}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className={cn(
        "shrink-0 space-y-1.5 border-t border-border/80 bg-[hsl(222_47%_6%)] px-1.5 pt-1.5",
        safeAreaBottom ? "pb-[max(0.375rem,env(safe-area-inset-bottom))]" : "pb-1.5",
      )}
    >
      {/* Portrait / narrow deck: full-width 3-layer tactile switcher (every button >= 44px, zero scrollbars) */}
      {layout === "portrait" ? (
        <>
          {onSendRaw && (
            <div
              role="tablist"
              aria-label="Keypad layers"
              className="grid grid-cols-3 gap-1 rounded-lg border border-border/70 bg-background/60 p-0.5"
            >
              {(
                [
                  { id: "keys", label: "Keys", icon: Terminal },
                  { id: "agent", label: "Agent", icon: Sparkles },
                  { id: "slash", label: "Slash", icon: Slash },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = portraitLayer === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={tab.label}
                    title={tab.label}
                    onPointerDown={(event) => {
                      onInteract();
                      event.preventDefault();
                      setPortraitLayer(tab.id);
                    }}
                    className={cn(
                      "flex h-9 touch-manipulation select-none items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground active:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {!onSendRaw || portraitLayer === "keys" ? renderStandardKeys() : null}
          {onSendRaw && portraitLayer === "agent" ? renderAgentKeys() : null}
          {onSendRaw && portraitLayer === "slash" ? renderSlashKeys() : null}
        </>
      ) : (
        /* Landscape / wide deck: pixel-aligned 12-column Agent + Keys rows + toggleable 8-column Slash row */
        <>
          {onSendRaw && landscapeSlashOpen && renderSlashKeys()}

          {onSendRaw && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-expanded={landscapeSlashOpen}
                aria-label="Toggle slash commands"
                title="Slash commands (/plan, /compact, /clear, /diff, /goal…)"
                onPointerDown={(event) => {
                  onInteract();
                  event.preventDefault();
                  setLandscapeSlashOpen((v) => !v);
                }}
                className={cn(
                  KEYCAP_BASE,
                  "w-11 shrink-0 font-mono",
                  landscapeSlashOpen ? KEYCAP_ACTIVE : cn(KEYCAP_IDLE, "text-primary"),
                )}
              >
                /
              </button>
              <div className="min-w-0 flex-1">{renderAgentKeys()}</div>
            </div>
          )}

          {renderStandardKeys()}
        </>
      )}
    </div>
  );
}
