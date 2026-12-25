// Phase 1 Staging 预览用高保真 Mock 数据与交互式模拟终端命令引擎。
import {
  ANONYMOUS_WORKSPACE_ID,
  ANONYMOUS_WORKSPACE_NAME,
  NAMESPACE_WORKSPACE_ID,
  type LocalSessionItem,
  type TerminalLine,
  type WorkbenchPersistedState,
  type WorkbenchWorkspace,
} from "./types";

const NOW = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const DEFAULT_COL3_RATIOS: readonly [number, number, number] = [0.34, 0.33, 0.33];

export function createNamespaceWorkspace(
  namespace: string,
  empty = false,
): WorkbenchWorkspace {
  return {
    id: NAMESPACE_WORKSPACE_ID,
    name: namespace,
    kind: "namespace",
    collapsed: false,
    layout: empty ? "single" : "split-horizontal",
    splitRatio: 0.52,
    splitRatioY: 0.5,
    col3Ratios: DEFAULT_COL3_RATIOS,
    panes: empty
      ? { p1: null, p2: null, p3: null, p4: null }
      : {
          p1: "sess-ns-claude",
          p2: "sess-ns-codex",
          p3: "sess-ns-agy",
          p4: "sess-ns-claude-sh1",
        },
    focusedPane: "p1",
    createdAt: NOW - 6 * HOUR,
  };
}

export function createNamespaceSeedSessions(namespace: string): LocalSessionItem[] {
  const exp20h = new Date(Date.now() + 20 * HOUR).toISOString();
  const exp6h = new Date(Date.now() + 6 * HOUR).toISOString();
  const exp45m = new Date(Date.now() + 45 * MINUTE).toISOString();
  return [
    {
      id: "sess-ns-claude",
      workspaceId: NAMESPACE_WORKSPACE_ID,
      label: "Claude Code · cf-ai-gateway",
      code: "k8m2x9p5q7w3r6t8",
      sessionSlug: `${namespace}.claude-main`,
      mode: "viewer",
      passcodeRequired: false,
      shellKind: "claude",
      supportsSpawn: true,
      status: "live",
      expiresAt: exp20h,
      createdAt: NOW - 3 * HOUR,
      lastConnectedAt: NOW - 2 * MINUTE,
      isMock: true,
    },
    {
      id: "sess-ns-claude-sh1",
      workspaceId: NAMESPACE_WORKSPACE_ID,
      label: "zsh · unit-tests",
      code: "m5n7b2v9c6x8z3k6",
      sessionSlug: `${namespace}.claude-main-sh-1`,
      mode: "viewer",
      passcodeRequired: false,
      parentSessionId: "sess-ns-claude",
      shellKind: "zsh",
      supportsSpawn: true,
      status: "live",
      expiresAt: exp20h,
      createdAt: NOW - 45 * MINUTE,
      lastConnectedAt: NOW - 1 * MINUTE,
      isMock: true,
    },
    {
      id: "sess-ns-codex",
      workspaceId: NAMESPACE_WORKSPACE_ID,
      label: "Codex CLI · protocol-adapt",
      code: "p3q9r5t2w8y6k7m6",
      sessionSlug: `${namespace}.codex-resp`,
      mode: "viewer",
      passcodeRequired: false,
      shellKind: "codex",
      supportsSpawn: true,
      status: "live",
      expiresAt: exp6h,
      createdAt: NOW - 2 * HOUR,
      lastConnectedAt: NOW - 5 * MINUTE,
      isMock: true,
    },
    {
      id: "sess-ns-agy",
      workspaceId: NAMESPACE_WORKSPACE_ID,
      label: "Antigravity (agy) · workspace",
      code: "h6j8k2m5n7p9q3r6",
      sessionSlug: `${namespace}.agy-main`,
      mode: "viewer",
      passcodeRequired: false,
      shellKind: "agy",
      supportsSpawn: true,
      status: "live",
      expiresAt: exp45m,
      createdAt: NOW - 75 * MINUTE,
      lastConnectedAt: NOW - 1 * MINUTE,
      isMock: true,
    },
  ];
}

export function createAnonymousWorkspace(empty = false): WorkbenchWorkspace {
  return {
    id: ANONYMOUS_WORKSPACE_ID,
    name: ANONYMOUS_WORKSPACE_NAME,
    kind: "anonymous",
    collapsed: false,
    layout: empty ? "single" : "split-horizontal",
    splitRatio: 0.52,
    splitRatioY: 0.5,
    col3Ratios: DEFAULT_COL3_RATIOS,
    panes: empty
      ? { p1: null, p2: null, p3: null, p4: null }
      : {
          p1: "sess-anon-claude",
          p2: "sess-anon-agy",
          p3: "sess-anon-sh1",
          p4: "sess-anon-tail",
        },
    focusedPane: "p1",
    createdAt: NOW - 5 * HOUR,
  };
}

export function createCleanInitialState(): WorkbenchPersistedState {
  return {
    version: 4,
    activeWorkspaceId: ANONYMOUS_WORKSPACE_ID,
    workspaces: [createAnonymousWorkspace(true)],
    sessions: [],
    history: [],
  };
}

export function createInitialMockState(): WorkbenchPersistedState {
  const wsGatewayId = "ws-cf-ai-gateway";
  const wsTokimekiId = "ws-tokimeki";
  const exp22h = new Date(Date.now() + 22 * HOUR).toISOString();
  const exp4h = new Date(Date.now() + 4 * HOUR).toISOString();
  const exp35m = new Date(Date.now() + 35 * MINUTE).toISOString();

  return {
    version: 4,
    activeWorkspaceId: ANONYMOUS_WORKSPACE_ID,
    workspaces: [
      createAnonymousWorkspace(),
      {
        id: wsGatewayId,
        name: "cf-ai-gateway",
        kind: "custom",
        collapsed: true,
        layout: "single",
        splitRatio: 0.5,
        splitRatioY: 0.5,
        col3Ratios: DEFAULT_COL3_RATIOS,
        panes: {
          p1: "sess-gw-macmini",
          p2: null,
          p3: null,
          p4: null,
        },
        focusedPane: "p1",
        createdAt: NOW - 4 * HOUR,
      },
      {
        id: wsTokimekiId,
        name: "tokimeki",
        kind: "custom",
        collapsed: false,
        layout: "single",
        splitRatio: 0.5,
        splitRatioY: 0.5,
        col3Ratios: DEFAULT_COL3_RATIOS,
        panes: {
          p1: "sess-toki-rfc",
          p2: "sess-toki-relay",
          p3: null,
          p4: null,
        },
        focusedPane: "p1",
        createdAt: NOW - 2 * HOUR,
      },
    ],
    sessions: [
      {
        id: "sess-anon-claude",
        workspaceId: ANONYMOUS_WORKSPACE_ID,
        label: "Claude Code · quick-share",
        code: "r8m2x9p5q7w3k6t8",
        sessionSlug: "anon.quick-share",
        mode: "viewer",
        passcodeRequired: false,
        shellKind: "claude",
        supportsSpawn: true,
        status: "live",
        expiresAt: exp22h,
        createdAt: NOW - 2 * HOUR,
        lastConnectedAt: NOW - 3 * MINUTE,
        isMock: true,
      },
      {
        id: "sess-anon-sh1",
        workspaceId: ANONYMOUS_WORKSPACE_ID,
        label: "zsh · watch-build",
        code: "v5n7b2k9c6x8z3m6",
        sessionSlug: "anon.quick-share-sh-1",
        mode: "viewer",
        passcodeRequired: false,
        parentSessionId: "sess-anon-claude",
        shellKind: "zsh",
        supportsSpawn: true,
        status: "live",
        createdAt: NOW - 35 * MINUTE,
        lastConnectedAt: NOW - 2 * MINUTE,
        isMock: true,
      },
      {
        id: "sess-anon-agy",
        workspaceId: ANONYMOUS_WORKSPACE_ID,
        label: "Antigravity (agy) · review",
        code: "w2e5r7t9y3u6p8a5",
        sessionSlug: "anon.agy-review",
        mode: "viewer",
        passcodeRequired: false,
        shellKind: "agy",
        supportsSpawn: true,
        status: "live",
        expiresAt: exp35m,
        createdAt: NOW - 65 * MINUTE,
        lastConnectedAt: NOW - 1 * MINUTE,
        isMock: true,
      },
      {
        id: "sess-anon-tail",
        workspaceId: ANONYMOUS_WORKSPACE_ID,
        label: "Staging Tail · wrangler",
        code: "t6y8u2v5w9x3z5b7",
        sessionSlug: "anon.wrangler-tail",
        mode: "listener",
        passcodeRequired: false,
        shellKind: "bash",
        supportsSpawn: false,
        status: "live",
        expiresAt: exp4h,
        createdAt: NOW - 90 * MINUTE,
        lastConnectedAt: NOW - 4 * MINUTE,
        isMock: true,
      },
      {
        id: "sess-gw-macmini",
        workspaceId: wsGatewayId,
        label: "Mac Mini · dev-shell",
        code: "c5d7f9g2h5j6k8m3",
        sessionSlug: "dev.macmini-zsh",
        mode: "viewer",
        passcodeRequired: true,
        shellKind: "zsh",
        supportsSpawn: true,
        status: "passcode-locked",
        createdAt: NOW - 3 * HOUR,
        lastConnectedAt: NOW - 20 * MINUTE,
        isMock: true,
      },
      {
        id: "sess-toki-rfc",
        workspaceId: wsTokimekiId,
        label: "Codex · spawn-shell RFC",
        code: "p3q9r5t2w8y7k7m6",
        sessionSlug: "toki.spawn-rfc",
        mode: "viewer",
        passcodeRequired: false,
        shellKind: "codex",
        supportsSpawn: true,
        status: "live",
        createdAt: NOW - 4 * HOUR,
        lastConnectedAt: NOW - 15 * MINUTE,
        isMock: true,
      },
      {
        id: "sess-toki-relay",
        workspaceId: wsTokimekiId,
        label: "Kimi Code · relay-v2",
        code: "b2c5d6f8g3h5j7k9",
        sessionSlug: "toki.kimi-relay",
        mode: "viewer",
        passcodeRequired: false,
        shellKind: "kimi",
        supportsSpawn: false,
        status: "offline",
        createdAt: NOW - 5 * HOUR,
        lastConnectedAt: NOW - 70 * MINUTE,
        isMock: true,
      },
    ],
    history: [
      {
        id: "hist-prod-hotfix",
        label: "Prod Hotfix · 12-24",
        code: "r9t7w5y3k8m6p5q2",
        sessionSlug: "anon.hotfix-1224",
        mode: "viewer",
        lastWorkspaceName: ANONYMOUS_WORKSPACE_NAME,
        lastConnectedAt: NOW - 16 * HOUR,
      },
      {
        id: "hist-aider-docs",
        label: "Aider · docs-sync",
        code: "z8x6c5v2b9n7m5k3",
        sessionSlug: "toki.aider-docs",
        mode: "listener",
        lastWorkspaceName: "tokimeki",
        lastConnectedAt: NOW - 30 * HOUR,
      },
    ],
  };
}

let lineSeq = 1;
export function makeLine(text: string, tone: TerminalLine["tone"] = "default"): TerminalLine {
  lineSeq += 1;
  return { id: `ln-${lineSeq}-${Date.now()}`, text, tone };
}

export function buildInitialTranscript(session: LocalSessionItem): TerminalLine[] {
  if (session.shellKind === "claude") {
    return [
      makeLine(`tokimeki relay attached -> ${session.sessionSlug} (v1 · capabilities.spawn=enabled)`, "info"),
      makeLine("╭─ Claude Code v2.1.358 ───────────────────────────────╮", "muted"),
      makeLine("│ Workspace: ~/workspace/cf-ai-gateway (develop)       │", "muted"),
      makeLine("│ Model: claude-opus-5-6 · TokiAPI Gateway             │", "muted"),
      makeLine("╰──────────────────────────────────────────────────────╯", "muted"),
      makeLine("> Checking multi-session 3-col / 4-pane workbench & Agent keypad...", "prompt"),
      makeLine("✓ All live protocol assertions passed.", "success"),
      makeLine("Tip: try `/plan`, `/compact`, `⇧Tab`, `help`, or [New Shell].", "muted"),
    ];
  }
  if (session.shellKind === "agy") {
    return [
      makeLine(`tokimeki relay attached -> ${session.sessionSlug} (v1 · capabilities.spawn=enabled)`, "info"),
      makeLine("Antigravity CLI (agy) · Multi-agent autonomous session", "muted"),
      makeLine("> /status", "prompt"),
      makeLine("  Mode: Plan & Execute · Active tools: workspace, tests, deploy", "default"),
      makeLine("  Pending confirmation: Run staging smoke check? [1. Yes / 2. Allow all]", "warn"),
      makeLine("Tip: tap [1·Yes], [⇧Tab], or [/Cmd] on the Agent keypad.", "muted"),
    ];
  }
  if (session.shellKind === "codex") {
    return [
      makeLine(`tokimeki relay attached -> ${session.sessionSlug} (v1 · capabilities.spawn=enabled)`, "info"),
      makeLine("OpenAI Codex CLI v0.180.0 · Responses API (verbatim)", "muted"),
      makeLine("> git log -n 3 --oneline", "prompt"),
      makeLine("318b7ee chore(release): prepare v0.2.0 — bump version and finalize CHANGELOG", "default"),
      makeLine("0b432cd fix(protocols): guard running tool_result content and complete live E2E", "default"),
      makeLine("9413b2c Merge feat/anthropic-claude-code-adaptation into develop", "default"),
      makeLine("Ready for input. Type `help` or `/diff`.", "muted"),
    ];
  }
  if (session.mode === "listener") {
    return [
      makeLine(`tokimeki listener attached -> ${session.sessionSlug} (read-only snapshots)`, "info"),
      makeLine("[11:48:02] GET  /api/health 200 4ms", "muted"),
      makeLine("[11:48:19] POST /v1/responses 200 verbatim 412ms", "success"),
      makeLine("[11:48:34] POST /v1/messages/count_tokens 200 upstream 88ms", "info"),
      makeLine("[11:49:01] POST /anthropic/v1/messages 200 stream 1.42s", "success"),
      makeLine("-- Listener mode: terminal input is disabled by protocol --", "warn"),
    ];
  }
  if (session.parentSessionId !== undefined) {
    return [
      makeLine(`spawn-shell-result ok -> ${session.sessionSlug} (inherited cwd)`, "info"),
      makeLine(`Started ${session.shellKind ?? "zsh"} child PTY on host · 120x40 fixed-grid`, "success"),
      makeLine("$ npx vitest run tests/responses-api.test.ts --maxWorkers=2", "prompt"),
      makeLine(" ✓ tests/responses-api.test.ts (75 tests) 2.86s", "success"),
      makeLine("Type `help`, `ls`, `git status`, or `clear`.", "muted"),
    ];
  }
  return [
    makeLine(`tokimeki relay attached -> ${session.sessionSlug}`, "info"),
    makeLine(`Connected (${session.shellKind ?? "shell"} · local-only workbench storage)`, "muted"),
    makeLine("Type `help`, `ls`, `git status`, `uname -a`, or `clear`.", "muted"),
  ];
}

export function evaluateMockCommand(
  raw: string,
  session: LocalSessionItem,
): { clear?: boolean; lines: TerminalLine[] } {
  const cmd = raw.trim();
  const isAgentCli =
    session.shellKind === "claude" ||
    session.shellKind === "codex" ||
    session.shellKind === "agy";
  const promptPrefix = isAgentCli ? ">" : "$";
  if (cmd.length === 0) {
    return { lines: [makeLine(promptPrefix, "prompt")] };
  }
  if (cmd === "clear" || cmd === "cls" || cmd === "/clear") {
    return { clear: true, lines: [] };
  }
  const echo = makeLine(`${promptPrefix} ${cmd}`, "prompt");
  switch (cmd) {
    case "/plan":
      return {
        lines: [
          echo,
          makeLine("Switched to Plan Mode (read-only exploration until plan approved).", "info"),
        ],
      };
    case "/compact":
      return {
        lines: [
          echo,
          makeLine("Compacted conversation history: 84.2k -> 14.8k tokens (saved 82%).", "success"),
        ],
      };
    case "/status":
      return {
        lines: [
          echo,
          makeLine(`Session ${session.sessionSlug} · status=${session.status} · spawn=${session.supportsSpawn ? "v1.2" : "off"}`, "info"),
        ],
      };
    case "/diff":
      return {
        lines: [
          echo,
          makeLine("M app/modules/tokimeki/workbench/components/split-canvas.tsx (+180/-42)", "default"),
          makeLine("M app/modules/tokimeki/viewer/mobile-keypad.tsx (+95/-18)", "default"),
        ],
      };
    case "/goal":
      return {
        lines: [
          echo,
          makeLine("Antigravity /goal activated: verifying acceptance criteria autonomously.", "info"),
        ],
      };
    case "1":
    case "y":
      return {
        lines: [
          echo,
          makeLine("✓ Approved tool execution once.", "success"),
        ],
      };
    case "2":
      return {
        lines: [
          echo,
          makeLine("✓ Approved and allowed for this session.", "success"),
        ],
      };
    case "n":
      return {
        lines: [
          echo,
          makeLine("Declined pending action; awaiting next instruction.", "warn"),
        ],
      };
    case "^C":
      return {
        lines: [
          makeLine("^C — Interrupted active generation.", "warn"),
        ],
      };
    case "help":
      return {
        lines: [
          echo,
          makeLine("Mock commands & Agent shortcuts:", "info"),
          makeLine("  /plan /compact /diff /status /goal /clear   Agent slash commands", "default"),
          makeLine("  ls  git status  uname -a  ps  clear         Shell commands", "default"),
          makeLine("Use [New Shell] in the pane header to test protocol spawn-shell.", "muted"),
        ],
      };
    case "ls":
      return {
        lines: [
          echo,
          makeLine("app/  drizzle/  scripts/  src/  tests/  CHANGELOG.md  package.json  wrangler.jsonc", "default"),
        ],
      };
    case "git status":
      return {
        lines: [
          echo,
          makeLine("On branch feat/tokimeki-workbench-mock", "default"),
          makeLine("nothing to commit, working tree clean", "success"),
        ],
      };
    case "uname -a":
      return {
        lines: [
          echo,
          makeLine("Darwin mac-studio.local 25.2.0 arm64 (tokimeki host 0.1.14 · spawn v1.2)", "default"),
        ],
      };
    case "ps":
      return {
        lines: [
          echo,
          makeLine("PID   TTY     CMD", "muted"),
          makeLine("4102  ttys01  tokimeki host claude --allow-spawn", "default"),
          makeLine("4189  ttys02  /bin/zsh -i (spawned child #1)", "info"),
          makeLine("4251  ttys03  tokimeki host agy --allow-spawn", "default"),
        ],
      };
    default:
      return {
        lines: [
          echo,
          makeLine(`[mock pty · ${session.sessionSlug}] ${cmd}`, "default"),
        ],
      };
  }
}
