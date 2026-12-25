// Tokimeki 多 Session 工作台核心类型（纯客户端本地存储，零服务端持久化、零遥测）。

export type SplitLayoutMode =
  | "single"
  | "split-horizontal"
  | "split-vertical"
  | "split-3col"
  | "grid-2x2";

export type PaneSlot = "p1" | "p2" | "p3" | "p4";

export type WorkspaceKind = "namespace" | "anonymous" | "custom";

export type SessionConnectionStatus =
  | "live"
  | "connecting"
  | "offline"
  | "passcode-locked";

export type SessionRoleMode = "viewer" | "listener";

export type SpawnShellKind =
  | "default"
  | "zsh"
  | "bash"
  | "sh"
  | "fish"
  | "pwsh"
  | "powershell"
  | "cmd";

export type SpawnCwdMode = "inherit" | "home";

export const NAMESPACE_WORKSPACE_ID = "ws-namespace";
export const ANONYMOUS_WORKSPACE_ID = "ws-anonymous";
export const ANONYMOUS_WORKSPACE_NAME = "Anonymous";

export interface WorkspacePanes {
  readonly p1: string | null;
  readonly p2: string | null;
  readonly p3: string | null;
  readonly p4: string | null;
}

export interface LocalSessionItem {
  readonly id: string;
  readonly workspaceId: string;
  readonly label: string;
  readonly code: string;
  readonly sessionSlug: string;
  readonly mode: SessionRoleMode;
  /** 仅标记该 session 是否需要 passcode；真实密码绝不写入 localStorage。 */
  readonly passcodeRequired: boolean;
  /** 若由协议 spawn-shell 派生，指向父 session 本地 id。 */
  readonly parentSessionId?: string;
  readonly shellKind?: string;
  /** Host 在 hello.capabilities.spawn 中声明是否支持远程派生新 shell。 */
  readonly supportsSpawn: boolean;
  /** Host advertised allowlisted shells for `spawn-shell` (runtime capability). */
  readonly allowedSpawnShells?: readonly string[];
  readonly status: SessionConnectionStatus;
  /** Invite link expiry ISO timestamp from POST /api/tokimeki/attach (if known). */
  readonly expiresAt?: string;
  readonly createdAt: number;
  readonly lastConnectedAt: number;
  readonly isMock?: boolean;
}

export interface WorkbenchWorkspace {
  readonly id: string;
  readonly name: string;
  readonly kind: WorkspaceKind;
  readonly collapsed: boolean;
  readonly layout: SplitLayoutMode;
  /** 左右分屏、上下分屏及 4 屏水平比例（0.25 ~ 0.75）。 */
  readonly splitRatio: number;
  /** 4 屏上下分割比例（0.25 ~ 0.75）。 */
  readonly splitRatioY: number;
  /** 3 列分屏三列比例（和为 1，每列至少 0.18）。 */
  readonly col3Ratios: readonly [number, number, number];
  readonly panes: WorkspacePanes;
  readonly focusedPane: PaneSlot;
  readonly createdAt: number;
}

export interface SessionHistoryItem {
  readonly id: string;
  readonly label: string;
  readonly code: string;
  readonly sessionSlug: string;
  readonly mode: SessionRoleMode;
  readonly lastWorkspaceName: string;
  readonly expiresAt?: string;
  readonly lastConnectedAt: number;
}

export interface WorkbenchPersistedState {
  readonly version: 4;
  readonly activeWorkspaceId: string;
  readonly workspaces: readonly WorkbenchWorkspace[];
  readonly sessions: readonly LocalSessionItem[];
  readonly history: readonly SessionHistoryItem[];
}

export type TerminalLineTone =
  | "default"
  | "prompt"
  | "muted"
  | "success"
  | "info"
  | "warn"
  | "error";

export interface TerminalLine {
  readonly id: string;
  readonly text: string;
  readonly tone: TerminalLineTone;
}

export interface SpawnShellOptions {
  readonly shell: SpawnShellKind;
  readonly cwd: SpawnCwdMode;
  readonly label: string;
  readonly target: "auto-split" | "p1" | "p2" | "sidebar-only";
}

/** 返回指定分屏模式下实际可见的窗格槽位。 */
export function visibleSlotsForLayout(layout: SplitLayoutMode): readonly PaneSlot[] {
  switch (layout) {
    case "single":
      return ["p1"];
    case "split-horizontal":
    case "split-vertical":
      return ["p1", "p2"];
    case "split-3col":
      return ["p1", "p2", "p3"];
    case "grid-2x2":
      return ["p1", "p2", "p3", "p4"];
  }
}

/** 左侧会话列表中窗格占用的紧凑徽标文字。 */
export function paneSlotBadge(layout: SplitLayoutMode, slot: PaneSlot): string {
  if (layout === "single") return "1";
  if (layout === "split-horizontal") return slot === "p1" ? "L" : "R";
  if (layout === "split-vertical") return slot === "p1" ? "T" : "B";
  if (layout === "split-3col") {
    if (slot === "p1") return "1";
    if (slot === "p2") return "2";
    return "3";
  }
  if (slot === "p1") return "TL";
  if (slot === "p2") return "TR";
  if (slot === "p3") return "BL";
  return "BR";
}
