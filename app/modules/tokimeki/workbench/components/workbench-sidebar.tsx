// Left workbench sidebar (unified collapsible workspace tree, icon-first actions, English UI).
import { useState, type DragEvent, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Columns3,
  Download,
  Eye,
  GitFork,
  Globe,
  GripVertical,
  History,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  MoreHorizontal,
  Plug,
  Plus,
  Power,
  RotateCcw,
  Rows2,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/hooks/use-session";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { formatExpiryBadge } from "../handoff";
import {
  paneSlotBadge,
  visibleSlotsForLayout,
  type LocalSessionItem,
  type PaneSlot,
  type SessionHistoryItem,
  type SplitLayoutMode,
  type WorkbenchWorkspace,
} from "../types";
import { DRAG_SESSION_MIME } from "./split-canvas";

interface WorkbenchSidebarProps {
  readonly workspaces: readonly WorkbenchWorkspace[];
  readonly activeWorkspace: WorkbenchWorkspace;
  readonly sessionsByWorkspace: ReadonlyMap<string, readonly LocalSessionItem[]>;
  readonly history: readonly SessionHistoryItem[];
  readonly userNamespace: string | null;
  readonly onToggleWorkspaceCollapse: (id: string) => void;
  readonly onSetAllWorkspacesCollapsed: (collapsed: boolean) => void;
  readonly onCreateWorkspace: (name: string) => void;
  readonly onDeleteWorkspace: (id: string) => void;
  readonly onOpenAttachDialog: (workspaceId?: string) => void;
  readonly onAssignToPane: (
    sessionId: string,
    slot: PaneSlot,
    autoLayout?: SplitLayoutMode,
    switchToOwnerWorkspace?: boolean,
  ) => void;
  readonly onToggleConnection: (sessionId: string) => void;
  readonly onRequestSpawnShell: (session: LocalSessionItem) => void;
  readonly onRemoveSession: (sessionId: string) => void;
  readonly onRestoreHistory: (historyId: string) => void;
  readonly onClearHistory: () => void;
  readonly onDisconnectAll: () => void;
  readonly onExportBackup: () => void;
  readonly onResetDemo: () => void;
  readonly onClearAllLocal: () => void;
  readonly onDragStateChange: (sessionId: string | null) => void;
  readonly onCloseMobileDrawer?: () => void;
}

const AVATAR_TONES = [
  "bg-indigo-500/20 text-indigo-300 border-indigo-400/30",
  "bg-emerald-500/20 text-emerald-300 border-emerald-400/30",
  "bg-amber-500/20 text-amber-300 border-amber-400/30",
  "bg-sky-500/20 text-sky-300 border-sky-400/30",
  "bg-violet-500/20 text-violet-300 border-violet-400/30",
  "bg-teal-500/20 text-teal-300 border-teal-400/30",
] as const;

function workspaceAvatarTone(ws: WorkbenchWorkspace): string {
  if (ws.kind === "namespace") {
    return "bg-primary/20 text-primary border-primary/40";
  }
  if (ws.kind === "anonymous") {
    return "bg-slate-500/20 text-slate-300 border-slate-500/30";
  }
  let hash = 0;
  for (let i = 0; i < ws.name.length; i += 1) {
    hash = (hash * 31 + ws.name.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length] ?? AVATAR_TONES[0];
}

function formatCompactAge(ts: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.round(diffHr / 24)}d`;
}

function orderWorkspaceSessions(sessions: readonly LocalSessionItem[]): LocalSessionItem[] {
  const childrenByParent = new Map<string, LocalSessionItem[]>();
  const roots: LocalSessionItem[] = [];
  for (const s of sessions) {
    if (s.parentSessionId && sessions.some((p) => p.id === s.parentSessionId)) {
      const list = childrenByParent.get(s.parentSessionId) ?? [];
      list.push(s);
      childrenByParent.set(s.parentSessionId, list);
    } else {
      roots.push(s);
    }
  }
  const out: LocalSessionItem[] = [];
  for (const root of roots) {
    out.push(root);
    const children = childrenByParent.get(root.id);
    if (children) out.push(...children);
  }
  return out;
}

const ACTION_ICON_BTN =
  "flex size-7 items-center justify-center rounded border border-border/80 bg-background/70 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function WorkbenchSidebar({
  workspaces,
  activeWorkspace,
  sessionsByWorkspace,
  history,
  userNamespace,
  onToggleWorkspaceCollapse,
  onSetAllWorkspacesCollapsed,
  onCreateWorkspace,
  onDeleteWorkspace,
  onOpenAttachDialog,
  onAssignToPane,
  onToggleConnection,
  onRequestSpawnShell,
  onRemoveSession,
  onRestoreHistory,
  onClearHistory,
  onDisconnectAll,
  onExportBackup,
  onResetDemo,
  onClearAllLocal,
  onDragStateChange,
  onCloseMobileDrawer,
}: WorkbenchSidebarProps) {
  const auth = useSession();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [treeMenuOpen, setTreeMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [connOpen, setConnOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const handleCreateWorkspaceSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (newWorkspaceName.trim().length === 0) return;
    onCreateWorkspace(newWorkspaceName);
    setNewWorkspaceName("");
    setCreatingWorkspace(false);
  };

  const handleDragStart = (sessionId: string, event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.setData(DRAG_SESSION_MIME, sessionId);
    event.dataTransfer.setData("text/plain", sessionId);
    event.dataTransfer.effectAllowed = "move";
    onDragStateChange(sessionId);
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    await authClient.signOut();
    window.location.reload();
  };

  return (
    <aside
      aria-label="Workspaces and sessions"
      className="flex h-full w-full flex-col border-r border-border bg-[hsl(222_47%_6%)] text-foreground"
    >
      {/* Top bar: brand + search + new workspace */}
      <div className="shrink-0 border-b border-border/70 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/tokimeki"
            className="flex items-center gap-2 rounded-md text-sm font-semibold tracking-tight text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-6 items-center justify-center rounded-md bg-brand/15 text-brand">
              <Terminal className="size-3.5" aria-hidden="true" />
            </span>
            <span>Tokimeki</span>
          </Link>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => {
                  if (v) setSearchQuery("");
                  return !v;
                });
              }}
              aria-label="Search sessions"
              aria-pressed={searchOpen}
              title="Search sessions"
              className={cn(
                "flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                searchOpen
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Search className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCreatingWorkspace((v) => !v)}
              aria-label="New workspace"
              title="New workspace"
              className={cn(
                "flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                creatingWorkspace
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Plus className="size-4" />
            </button>
            {onCloseMobileDrawer && (
              <button
                type="button"
                onClick={onCloseMobileDrawer}
                aria-label="Close sidebar"
                title="Close sidebar"
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        {searchOpen && (
          <div className="mt-2">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search sessions…"
              aria-label="Filter workspaces and sessions"
              className="h-8 text-xs"
              autoFocus
            />
          </div>
        )}
      </div>

      {/* Main scroll area: unified collapsible workspace tree */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        <div className="relative mb-1 flex items-center justify-between px-2 py-1">
          <span className="text-xs font-medium text-muted-foreground">Workspaces</span>
          <button
            type="button"
            onClick={() => setTreeMenuOpen((v) => !v)}
            aria-label="Workspace options"
            aria-expanded={treeMenuOpen}
            title="Workspace options"
            className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SlidersHorizontal className="size-3.5" />
          </button>

          {treeMenuOpen && (
            <div className="absolute right-2 top-8 z-20 w-36 rounded-lg border border-border bg-card p-1 text-xs shadow-lg">
              <button
                type="button"
                onClick={() => {
                  onOpenAttachDialog(activeWorkspace.id);
                  setTreeMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-foreground hover:bg-muted"
              >
                <Plus className="size-3.5 text-primary" />
                <span>Attach</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetAllWorkspacesCollapsed(false);
                  setTreeMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-foreground hover:bg-muted"
              >
                <ChevronDown className="size-3.5 text-muted-foreground" />
                <span>Expand all</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetAllWorkspacesCollapsed(true);
                  setTreeMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-foreground hover:bg-muted"
              >
                <ChevronRight className="size-3.5 text-muted-foreground" />
                <span>Collapse all</span>
              </button>
            </div>
          )}
        </div>

        {creatingWorkspace && (
          <form
            onSubmit={handleCreateWorkspaceSubmit}
            className="mb-2 flex items-center gap-1.5 px-1.5"
          >
            <Input
              value={newWorkspaceName}
              onChange={(e) => setNewWorkspaceName(e.target.value)}
              placeholder="Workspace name…"
              className="h-8 text-xs"
              autoFocus
            />
            <Button type="submit" size="sm" className="h-8 px-2.5 text-xs">
              Add
            </Button>
          </form>
        )}

        <div className="space-y-1">
          {workspaces.map((ws) => {
            const rawSessions = sessionsByWorkspace.get(ws.id) ?? [];
            const orderedSessions = orderWorkspaceSessions(rawSessions);
            const filteredSessions =
              normalizedQuery.length === 0
                ? orderedSessions
                : orderedSessions.filter(
                    (s) =>
                      s.label.toLowerCase().includes(normalizedQuery) ||
                      s.sessionSlug.toLowerCase().includes(normalizedQuery) ||
                      ws.name.toLowerCase().includes(normalizedQuery),
                  );

            if (
              normalizedQuery.length > 0 &&
              !ws.name.toLowerCase().includes(normalizedQuery) &&
              filteredSessions.length === 0
            ) {
              return null;
            }

            const isExpanded = normalizedQuery.length > 0 ? true : !ws.collapsed;
            const isActiveWs = ws.id === activeWorkspace.id;

            return (
              <div key={ws.id} className="space-y-0.5">
                {/* Workspace collapsible row */}
                <div
                  className={cn(
                    "group flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors",
                    isActiveWs
                      ? "bg-muted/45 text-foreground"
                      : "text-foreground/90 hover:bg-muted/35",
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => onToggleWorkspaceCollapse(ws.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-[5px] border text-[11px] font-semibold",
                        workspaceAvatarTone(ws),
                      )}
                      aria-hidden="true"
                    >
                      {ws.kind === "anonymous" ? (
                        <Globe className="size-3" />
                      ) : (
                        ws.name.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <span className="truncate text-[13px] font-medium">{ws.name}</span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAttachDialog(ws.id);
                      }}
                      title={`Attach session to ${ws.name}`}
                      aria-label={`Attach session to ${ws.name}`}
                      className="flex size-6 items-center justify-center rounded text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Plus className="size-3.5" />
                    </button>

                    {ws.kind === "custom" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteWorkspace(ws.id);
                        }}
                        title={`Delete ${ws.name}`}
                        aria-label={`Delete workspace ${ws.name}`}
                        className="hidden size-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive group-hover:flex focus-visible:flex"
                      >
                        <X className="size-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleWorkspaceCollapse(ws.id)}
                      aria-label={isExpanded ? `Collapse ${ws.name}` : `Expand ${ws.name}`}
                      className="flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      {isExpanded ? (
                        <ChevronDown className="size-3.5" />
                      ) : (
                        <ChevronRight className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Nested sessions */}
                {isExpanded && (
                  <div className="space-y-0.5 pl-2">
                    {filteredSessions.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onOpenAttachDialog(ws.id)}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground/80 hover:bg-muted/35 hover:text-foreground"
                      >
                        <Plus className="size-3" aria-hidden="true" />
                        <span>Attach session…</span>
                      </button>
                    ) : (
                      filteredSessions.map((item) => {
                        const visibleSlots = visibleSlotsForLayout(activeWorkspace.layout);
                        const mountedSlot =
                          visibleSlots.find((s) => activeWorkspace.panes[s] === item.id) ?? null;
                        const isMounted = mountedSlot !== null;
                        const isChild = item.parentSessionId !== undefined;
                        const menuOpen = openMenuId === item.id;
                        const expiry = formatExpiryBadge(item.expiresAt);

                        return (
                          <div
                            key={item.id}
                            draggable
                            onDragStart={(e) => handleDragStart(item.id, e)}
                            onDragEnd={() => onDragStateChange(null)}
                            className={cn(
                              "group/sess relative rounded-lg border transition-colors",
                              isChild && "ml-3.5",
                              isMounted
                                ? "border-border/80 bg-muted/70 text-foreground"
                                : "border-transparent bg-transparent text-foreground/85 hover:bg-muted/35 hover:text-foreground",
                            )}
                          >
                            <div className="flex items-center gap-1.5 px-2 py-1.5">
                              <span
                                className="cursor-grab text-muted-foreground/35 group-hover/sess:text-muted-foreground active:cursor-grabbing"
                                title="Drag into a split pane"
                                aria-hidden="true"
                              >
                                <GripVertical className="size-3" />
                              </span>

                              <button
                                type="button"
                                onClick={() => {
                                  onAssignToPane(
                                    item.id,
                                    activeWorkspace.focusedPane,
                                    undefined,
                                    true,
                                  );
                                  onCloseMobileDrawer?.();
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span
                                  className={cn(
                                    "size-1.5 shrink-0 rounded-full",
                                    item.status === "live" && "bg-emerald-400",
                                    item.status === "passcode-locked" && "bg-amber-400",
                                    item.status === "connecting" && "bg-amber-400 animate-pulse",
                                    item.status === "offline" && "bg-slate-500",
                                  )}
                                  aria-hidden="true"
                                />
                                {isChild && (
                                  <GitFork
                                    className="size-3 shrink-0 text-primary"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="truncate text-[13px] leading-snug">
                                  {item.label}
                                </span>
                                {item.mode === "listener" && (
                                  <Eye
                                    className="size-3 shrink-0 text-muted-foreground"
                                    aria-label="Read-only listener"
                                  />
                                )}
                                {item.status === "passcode-locked" && (
                                  <Lock
                                    className="size-3 shrink-0 text-amber-400"
                                    aria-label="Passcode required"
                                  />
                                )}
                              </button>

                              {mountedSlot !== null ? (
                                <span className="shrink-0 rounded bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                                  {paneSlotBadge(activeWorkspace.layout, mountedSlot)}
                                </span>
                              ) : expiry ? (
                                <span
                                  title={expiry.title}
                                  className={cn(
                                    "shrink-0 font-mono text-[10px] tabular-nums group-hover/sess:hidden",
                                    expiry.expired
                                      ? "text-rose-400"
                                      : expiry.soon
                                        ? "text-amber-300"
                                        : "text-muted-foreground",
                                  )}
                                >
                                  {expiry.label}
                                </span>
                              ) : (
                                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground group-hover/sess:hidden">
                                  {formatCompactAge(item.lastConnectedAt)}
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => setOpenMenuId(menuOpen ? null : item.id)}
                                aria-label={`Actions for ${item.label}`}
                                aria-expanded={menuOpen}
                                title="Actions"
                                className={cn(
                                  "size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                  menuOpen || isMounted
                                    ? "flex"
                                    : "hidden group-hover/sess:flex",
                                )}
                              >
                                <MoreHorizontal className="size-3.5" />
                              </button>
                            </div>

                            {/* Single-row icon-only action strip */}
                            {menuOpen && (
                              <div className="flex items-center gap-1 border-t border-border/70 bg-card/90 px-2 py-1.5">
                                <button
                                  type="button"
                                  title="Primary pane"
                                  aria-label="Open in primary pane"
                                  onClick={() => {
                                    onAssignToPane(item.id, "p1", undefined, false);
                                    setOpenMenuId(null);
                                    onCloseMobileDrawer?.();
                                  }}
                                  className={ACTION_ICON_BTN}
                                >
                                  <Square className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Split right"
                                  aria-label="Open in right pane"
                                  onClick={() => {
                                    onAssignToPane(item.id, "p2", "split-horizontal", false);
                                    setOpenMenuId(null);
                                    onCloseMobileDrawer?.();
                                  }}
                                  className={ACTION_ICON_BTN}
                                >
                                  <Columns2 className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Split bottom"
                                  aria-label="Open in bottom pane"
                                  onClick={() => {
                                    onAssignToPane(item.id, "p2", "split-vertical", false);
                                    setOpenMenuId(null);
                                    onCloseMobileDrawer?.();
                                  }}
                                  className={ACTION_ICON_BTN}
                                >
                                  <Rows2 className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="3-column pane"
                                  aria-label="Open in 3rd column"
                                  onClick={() => {
                                    onAssignToPane(item.id, "p3", "split-3col", false);
                                    setOpenMenuId(null);
                                    onCloseMobileDrawer?.();
                                  }}
                                  className={ACTION_ICON_BTN}
                                >
                                  <Columns3 className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="4-pane grid"
                                  aria-label="Open in 4-pane grid"
                                  onClick={() => {
                                    onAssignToPane(item.id, "p4", "grid-2x2", false);
                                    setOpenMenuId(null);
                                    onCloseMobileDrawer?.();
                                  }}
                                  className={ACTION_ICON_BTN}
                                >
                                  <LayoutGrid className="size-3.5" />
                                </button>

                                <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />

                                {item.status === "live" &&
                                  item.mode === "viewer" &&
                                  item.supportsSpawn && (
                                    <button
                                      type="button"
                                      title="Spawn new shell"
                                      aria-label="Spawn new shell"
                                      onClick={() => {
                                        onRequestSpawnShell(item);
                                        setOpenMenuId(null);
                                      }}
                                      className="flex size-7 items-center justify-center rounded border border-primary/40 bg-primary/10 text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <GitFork className="size-3.5" />
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  title={item.status === "live" ? "Disconnect" : "Reconnect"}
                                  aria-label={item.status === "live" ? "Disconnect" : "Reconnect"}
                                  onClick={() => {
                                    onToggleConnection(item.id);
                                    setOpenMenuId(null);
                                  }}
                                  className={ACTION_ICON_BTN}
                                >
                                  {item.status === "live" ? (
                                    <Power className="size-3.5" />
                                  ) : (
                                    <Plug className="size-3.5 text-emerald-400" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  title="Archive"
                                  aria-label="Archive session"
                                  onClick={() => {
                                    onRemoveSession(item.id);
                                    setOpenMenuId(null);
                                  }}
                                  className="flex size-7 items-center justify-center rounded border border-border/80 bg-background/70 text-destructive transition-colors hover:border-destructive/50 hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* History */}
        <div className="mt-4 border-t border-border/70 pt-2.5">
          <div className="flex items-center justify-between px-2 pb-1">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {historyOpen ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              <History className="size-3" />
              <span>History ({history.length})</span>
            </button>
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-[11px] text-muted-foreground hover:text-destructive"
              >
                Clear
              </button>
            )}
          </div>

          {historyOpen && (
            <div className="mt-1 space-y-1 px-1">
              {history.length === 0 ? (
                <p className="px-2 py-1 text-[11px] text-muted-foreground/80">Empty</p>
              ) : (
                history.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground/90">{item.label}</div>
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="truncate font-mono">{item.sessionSlug}</span>
                        <span>·</span>
                        <span className="shrink-0">{formatCompactAge(item.lastConnectedAt)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRestoreHistory(item.id)}
                      title="Restore to active workspace"
                      aria-label={`Restore ${item.label}`}
                      className="flex size-7 shrink-0 items-center justify-center rounded border border-border text-muted-foreground hover:border-primary/60 hover:bg-muted hover:text-foreground"
                    >
                      <RotateCcw className="size-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Local Storage & Connections */}
        <div className="mt-2 border-t border-border/70 pt-2.5">
          <button
            type="button"
            onClick={() => setConnOpen((v) => !v)}
            className="flex w-full items-center justify-between px-2 pb-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              {connOpen ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              <ShieldCheck className="size-3.5 text-success" />
              <span>Local Storage</span>
            </span>
          </button>

          {connOpen && (
            <div className="mx-1 mt-1.5 flex items-center gap-1.5 rounded-lg border border-border/80 bg-card/50 p-2">
              <button
                type="button"
                onClick={onDisconnectAll}
                title="Disconnect active workspace"
                aria-label="Disconnect active workspace"
                className={ACTION_ICON_BTN}
              >
                <Power className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onExportBackup}
                title="Export JSON backup"
                aria-label="Export JSON backup"
                className={ACTION_ICON_BTN}
              >
                <Download className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onResetDemo}
                title="Reset mock data"
                aria-label="Reset mock data"
                className={ACTION_ICON_BTN}
              >
                <RotateCcw className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onClearAllLocal}
                title="Clear local storage"
                aria-label="Clear local storage"
                className="flex size-7 items-center justify-center rounded border border-border/80 bg-background/70 text-destructive transition-colors hover:border-destructive/50 hover:bg-destructive/10"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-left user account management */}
      <div className="relative shrink-0 border-t border-border/80 bg-[hsl(222_47%_5%)] p-2.5">
        {auth.isMounted && auth.user ? (
          <div>
            {accountMenuOpen && (
              <div className="mb-2 space-y-1 rounded-lg border border-border bg-card p-1.5 text-xs shadow-lg">
                <Link
                  to="/meki"
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground hover:bg-muted"
                >
                  <Terminal className="size-3.5 text-muted-foreground" />
                  <span>Meki Console</span>
                </Link>
                <Link
                  to="/dashboard"
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground hover:bg-muted"
                >
                  <LayoutDashboard className="size-3.5 text-muted-foreground" />
                  <span>Dashboard</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-destructive hover:bg-destructive/10"
                >
                  <LogOut className="size-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setAccountMenuOpen((v) => !v)}
              aria-expanded={accountMenuOpen}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/20 text-xs font-semibold text-primary">
                  {(auth.user.name || auth.user.email).slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-foreground">
                      {auth.user.name || auth.user.email}
                    </span>
                    {userNamespace && (
                      <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {userNamespace}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {auth.user.email}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground transition-transform",
                  accountMenuOpen && "rotate-180",
                )}
              />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
                <User className="size-3.5" aria-hidden="true" />
              </span>
              <span className="truncate text-xs font-medium text-foreground">Guest</span>
            </div>
            <Link
              to="/login?redirect=/tokimeki"
              state={{ from: "/tokimeki" }}
              title="Sign in"
              aria-label="Sign in"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground hover:border-primary/60 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogIn className="size-3.5" aria-hidden="true" />
              <span>Sign in</span>
            </Link>
          </div>
        )}
      </div>
    </aside>
  );
}
