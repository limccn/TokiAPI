// 移动端自定义按键栏使用的终端字节序列与组合键处理。
// 纯数据/逻辑，无 DOM/React 依赖，可单测。
export type TerminalKeyId =
  | "escape"
  | "tab"
  | "enter"
  | "backspace"
  | "arrowUp"
  | "arrowDown"
  | "arrowLeft"
  | "arrowRight";

export interface ModifierState {
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

export type ModifierId = keyof ModifierState;

export const NO_MODIFIERS: ModifierState = { ctrl: false, alt: false, shift: false };

export function toggleModifier(state: ModifierState, id: ModifierId): ModifierState {
  return { ...state, [id]: !state[id] };
}

const ARROW_LETTERS: Readonly<Record<string, string>> = {
  arrowUp: "A",
  arrowDown: "B",
  arrowRight: "C",
  arrowLeft: "D",
};

/** xterm modifier parameter: 1 + Shift(1) + Alt(2) + Ctrl(4). */
function modifierParameter(modifiers: ModifierState): number {
  return 1 + (modifiers.shift ? 1 : 0) + (modifiers.alt ? 2 : 0) + (modifiers.ctrl ? 4 : 0);
}

/** Encode a keypad key with the currently latched modifiers. */
export function encodeTerminalKey(
  id: TerminalKeyId,
  modifiers: ModifierState = NO_MODIFIERS,
): string {
  if (id === "escape") return "\x1b";
  if (id === "tab") {
    if (modifiers.shift) return "\x1b[Z"; // backtab
    return modifiers.alt ? "\x1b\t" : "\t";
  }
  if (id === "enter") return modifiers.alt ? "\x1b\r" : "\r";
  if (id === "backspace") return modifiers.alt ? "\x1b\x7f" : "\x7f";
  const letter = ARROW_LETTERS[id];
  if (letter === undefined) return "";
  const parameter = modifierParameter(modifiers);
  return parameter === 1 ? `\x1b[${letter}` : `\x1b[1;${parameter}${letter}`;
}

export function terminalKeyBytes(
  id: TerminalKeyId,
  modifiers: ModifierState = NO_MODIFIERS,
): Uint8Array {
  return new TextEncoder().encode(encodeTerminalKey(id, modifiers));
}

function applyCtrl(char: string): string | null {
  if (char === " ") return "\x00";
  if (char === "?") return "\x7f";
  const code = char.toUpperCase().charCodeAt(0);
  // '@'..'_' map to NUL..US; A..Z map to 1..26.
  if (code >= 64 && code <= 95) return String.fromCharCode(code - 64);
  return null;
}

/**
 * Emulate latched Ctrl/Alt/Shift for input coming from the native keyboard.
 *
 * Only single-character input and the common special keys are transformed.
 * Multi-character data (bracketed paste, terminal query replies) passes through
 * untouched so a latched modifier cannot corrupt it.
 */
export function applyModifiersToInput(data: string, modifiers: ModifierState): string {
  if (!modifiers.ctrl && !modifiers.alt && !modifiers.shift) return data;

  const arrow = /^\x1b\[([ABCD])$/.exec(data);
  if (arrow !== null) {
    const parameter = modifierParameter(modifiers);
    return parameter === 1 ? data : `\x1b[1;${parameter}${arrow[1]}`;
  }
  if (data === "\t") {
    if (modifiers.shift) return "\x1b[Z";
    return modifiers.alt ? "\x1b\t" : data;
  }
  if (data === "\r") return modifiers.alt ? "\x1b\r" : data;
  if (data === "\x7f") return modifiers.alt ? "\x1b\x7f" : data;
  if (data.length !== 1) return data;

  let char = data;
  if (modifiers.ctrl) {
    const mapped = applyCtrl(char);
    if (mapped !== null) char = mapped;
  } else if (modifiers.shift) {
    char = char.toUpperCase();
  }
  if (modifiers.alt) char = "\x1b" + char;
  return char;
}

export interface AgentQuickAction {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  /** Raw byte/text sequence sent to the PTY. */
  readonly sequence: string;
  /** Readable representation for mock terminal echo. */
  readonly mockCommand: string;
  readonly tone?: "default" | "accent" | "danger" | "confirm";
}

export interface AgentSlashCommand {
  readonly id: string;
  readonly command: string;
  readonly hint: string;
}

/**
 * High-frequency 1-tap shortcuts tailored for Agent CLIs (Claude Code, Codex CLI,
 * Antigravity `agy`, Gemini CLI) on touch devices.
 */
export const AGENT_QUICK_ACTIONS: readonly AgentQuickAction[] = [
  {
    id: "shift-tab",
    label: "⇧Tab",
    title: "Cycle agent mode (Normal / Auto-Accept / Plan)",
    sequence: "\x1b[Z",
    mockCommand: "[Shift+Tab] cycle agent mode",
    tone: "accent",
  },
  {
    id: "ctrl-c",
    label: "^C",
    title: "Interrupt / stop agent generation (Ctrl+C)",
    sequence: "\x03",
    mockCommand: "^C",
    tone: "danger",
  },
  {
    id: "esc-esc",
    label: "Esc²",
    title: "Rewind / cancel nested prompt (Esc Esc)",
    sequence: "\x1b\x1b",
    mockCommand: "[Esc×2] rewind",
    tone: "default",
  },
  {
    id: "approve-1",
    label: "1·Yes",
    title: "Approve tool call option 1 (1 + Enter)",
    sequence: "1\r",
    mockCommand: "1",
    tone: "confirm",
  },
  {
    id: "approve-2",
    label: "2·All",
    title: "Approve & allow session option 2 (2 + Enter)",
    sequence: "2\r",
    mockCommand: "2",
    tone: "confirm",
  },
  {
    id: "yes",
    label: "y↵",
    title: "Confirm yes (y + Enter)",
    sequence: "y\r",
    mockCommand: "y",
    tone: "confirm",
  },
  {
    id: "no",
    label: "n↵",
    title: "Reject / decline (n + Enter)",
    sequence: "n\r",
    mockCommand: "n",
    tone: "default",
  },
  {
    id: "ctrl-o",
    label: "^O",
    title: "Toggle verbose transcript / thinking (Ctrl+O)",
    sequence: "\x0f",
    mockCommand: "[Ctrl+O] toggle transcript",
    tone: "default",
  },
  {
    id: "ctrl-r",
    label: "^R",
    title: "Reverse history search (Ctrl+R)",
    sequence: "\x12",
    mockCommand: "[Ctrl+R] search history",
    tone: "default",
  },
  {
    id: "newline",
    label: "↵Ln",
    title: "Insert newline without submitting (Alt+Enter)",
    sequence: "\x1b\r",
    mockCommand: "[Alt+Enter] newline",
    tone: "default",
  },
  {
    id: "mention",
    label: "@",
    title: "Insert @ file reference prefix",
    sequence: "@",
    mockCommand: "@",
    tone: "accent",
  },
  {
    id: "bash",
    label: "!",
    title: "Insert ! shell passthrough prefix",
    sequence: "!",
    mockCommand: "!",
    tone: "accent",
  },
];

/** Common slash commands across Antigravity (agy), Claude Code, and Codex CLI. */
export const AGENT_SLASH_COMMANDS: readonly AgentSlashCommand[] = [
  { id: "plan", command: "/plan", hint: "Plan mode" },
  { id: "compact", command: "/compact", hint: "Compact context" },
  { id: "clear", command: "/clear", hint: "Reset context" },
  { id: "diff", command: "/diff", hint: "Review diff" },
  { id: "status", command: "/status", hint: "Session status" },
  { id: "model", command: "/model", hint: "Switch model" },
  { id: "goal", command: "/goal", hint: "Autonomous goal" },
  { id: "resume", command: "/resume", hint: "Resume session" },
];
