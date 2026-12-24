// 移动端终端虚拟按键栏（2×6 竖屏 / 1×12 横屏，Phase 3C 从 terminal-page.tsx 拆出）。
import type { PointerEvent as ReactPointerEvent } from "react";
import { Keyboard, KeyboardOff } from "lucide-react";
import type { ModifierId, ModifierState, TerminalKeyId } from "./keymap";

type KeypadItem =
  | { readonly kind: "key"; readonly id: TerminalKeyId; readonly label: string }
  | { readonly kind: "modifier"; readonly id: ModifierId; readonly label: string }
  | { readonly kind: "paste"; readonly label: string }
  | { readonly kind: "keyboard" };

// Portrait: two rows of six. Landscape: one row of twelve.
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

const KEY_BUTTON_CLASS =
  "flex h-11 min-w-0 touch-manipulation select-none items-center justify-center rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400";
const KEY_BUTTON_IDLE = "bg-neutral-800 text-neutral-100 active:bg-neutral-700";
const KEY_BUTTON_ACTIVE = "bg-sky-400 text-neutral-950";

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

export function MobileKeypad({
  layout,
  modifiers,
  keyboardVisible,
  onKey,
  onToggleModifier,
  onPaste,
  onToggleKeyboard,
  onInteract,
}: {
  layout: "portrait" | "landscape";
  modifiers: ModifierState;
  keyboardVisible: boolean;
  onKey: (id: TerminalKeyId) => void;
  onToggleModifier: (id: ModifierId) => void;
  onPaste: () => void;
  onToggleKeyboard: () => void;
  onInteract: () => void;
}) {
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
  return (
    <div className="shrink-0 border-t border-neutral-800 bg-neutral-950/95 px-1.5 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
      <div
        className={`grid gap-1.5 ${layout === "landscape" ? "overflow-x-auto" : "grid-cols-6"}`}
        style={
          layout === "landscape"
            ? { gridTemplateColumns: "repeat(12, minmax(44px, 1fr))" }
            : undefined
        }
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
              className={`${KEY_BUTTON_CLASS} ${
                activeModifier || activeKeyboard ? KEY_BUTTON_ACTIVE : KEY_BUTTON_IDLE
              }`}
              onPointerDown={handlePointerDown(item)}
              onClick={item.kind === "paste" ? onPaste : undefined}
            >
              {item.kind === "keyboard" ? (
                keyboardVisible ? (
                  <KeyboardOff className="size-5" aria-hidden="true" />
                ) : (
                  <Keyboard className="size-5" aria-hidden="true" />
                )
              ) : (
                label
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
