// /tokimeki — Unified Tokimeki Multi-Session Workspace (absorbs /tokimeki/host and /tokimeki/attach).
// 100% browser localStorage persistence, zero remote persistence, zero telemetry.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Columns2,
  Columns3,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Rows2,
  Sparkles,
  Square,
} from "lucide-react";
import { useLocation, useSearchParams } from "react-router";
import { GithubMark } from "@/components/ui/github-mark";
import { useIsMobile, useMediaQuery } from "@/hooks/use-media-query";
import { useSession } from "@/hooks/use-session";
import { TOKIMEKI_GITHUB_URL } from "@/lib/site-links";
import { cn } from "@/lib/utils";
import { useTokimekiNamespace } from "@/modules/tokimeki/hooks/use-tokimeki-invites";
import type { TokimekiViewerClient } from "@/modules/tokimeki/viewer/client";
import {
  readRememberedPasscode,
  rememberPasscode,
} from "@/modules/tokimeki/viewer/passcode-store";
import {
  NewSessionDialog,
  type NewSessionTab,
} from "@/modules/tokimeki/workbench/components/new-session-dialog";
import { SpawnShellDialog } from "@/modules/tokimeki/workbench/components/spawn-shell-dialog";
import { SplitCanvas } from "@/modules/tokimeki/workbench/components/split-canvas";
import { WorkbenchSidebar } from "@/modules/tokimeki/workbench/components/workbench-sidebar";
import {
  consumeWorkspaceHandoff,
  extractImportCodeFromLocation,
  type WorkspaceHandoffPayload,
} from "@/modules/tokimeki/workbench/handoff";
import { useWorkbenchStore } from "@/modules/tokimeki/workbench/hooks/use-workbench-store";
import {
  visibleSlotsForLayout,
  type LocalSessionItem,
  type SpawnShellOptions,
  type SplitLayoutMode,
} from "@/modules/tokimeki/workbench/types";

const LAYOUT_OPTIONS: readonly {
  readonly id: SplitLayoutMode;
  readonly label: string;
  readonly icon: typeof Square;
}[] = [
  { id: "single", label: "Single pane", icon: Square },
  { id: "split-horizontal", label: "Split left / right", icon: Columns2 },
  { id: "split-vertical", label: "Split top / bottom", icon: Rows2 },
  { id: "split-3col", label: "Split 3 columns", icon: Columns3 },
  { id: "grid-2x2", label: "Split 4 panes (2x2)", icon: LayoutGrid },
];

export default function TokimekiWorkspacePage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const routeFocus: NewSessionTab | null =
    location.pathname === "/tokimeki/host"
      ? "host"
      : location.pathname === "/tokimeki/attach"
        ? "attach"
        : null;

  // CLI's `attachPageUrl` is `/tokimeki/attach#t-<code>` — render QR + quick attach in modal.
  const sharedAttachCode =
    routeFocus === "attach" && /^#t-[2356789abcdefghjkmnpqrstuvwxyz]{16}$/u.test(location.hash)
      ? location.hash.slice(3)
      : null;

  const [initialImport] = useState<WorkspaceHandoffPayload | null>(() => {
    // Do not auto-connect `/tokimeki/attach#t-<code>`; that route shows the QR/attach sheet first.
    if (routeFocus === "attach" && location.hash.startsWith("#t-")) {
      return null;
    }
    const code = extractImportCodeFromLocation(location.hash, location.search);
    const handoff = consumeWorkspaceHandoff(code);
    if (handoff !== null) return handoff;
    if (code !== null) return { code };
    return null;
  });

  // Scrub #import= / ?import= immediately so invite codes never linger in the address bar.
  useEffect(() => {
    let changed = false;
    if (searchParams.has("import")) {
      const next = new URLSearchParams(searchParams);
      next.delete("import");
      setSearchParams(next, { replace: true });
      changed = true;
    }
    if (
      typeof window !== "undefined" &&
      (window.location.hash.startsWith("#import=") ||
        (routeFocus !== "attach" && window.location.hash.startsWith("#t-")))
    ) {
      const cleanUrl = `${window.location.pathname}${changed ? "" : window.location.search}`;
      window.history.replaceState(window.history.state, "", cleanUrl);
    }
  }, [routeFocus, searchParams, setSearchParams]);

  const auth = useSession();
  const signedIn = auth.isMounted && auth.user !== null;
  const namespaceQuery = useTokimekiNamespace(signedIn);

  const resolvedNamespace = useMemo<string | null>(() => {
    if (!signedIn || !auth.user) return null;
    if (namespaceQuery.data?.namespace) return namespaceQuery.data.namespace;
    if (namespaceQuery.isPending) return null;
    const fallback = (auth.user.name || auth.user.email.split("@")[0] || "me").trim();
    return fallback.length > 0 ? fallback : "me";
  }, [auth.user, namespaceQuery.data?.namespace, namespaceQuery.isPending, signedIn]);

  const store = useWorkbenchStore(initialImport, {
    signedIn,
    namespace: resolvedNamespace,
  });

  const isMobileViewport = useIsMobile();
  const isCoarsePointer = useMediaQuery("(pointer: coarse)");
  const isTouchDevice = isMobileViewport || isCoarsePointer;

  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [newSessionState, setNewSessionState] = useState<{
    readonly workspaceId: string;
    readonly tab: NewSessionTab;
  } | null>(() =>
    routeFocus !== null
      ? { workspaceId: store.activeWorkspace.id, tab: routeFocus }
      : null,
  );
  const [spawnTarget, setSpawnTarget] = useState<LocalSessionItem | null>(null);
  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const liveClientsRef = useRef<Map<string, TokimekiViewerClient>>(new Map());

  // Sync modal when navigating directly between /tokimeki/host and /tokimeki/attach.
  useEffect(() => {
    if (routeFocus !== null) {
      setNewSessionState({ workspaceId: store.activeWorkspace.id, tab: routeFocus });
    }
  }, [routeFocus, store.activeWorkspace.id]);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 3000);
  }, []);

  const registerLiveClient = useCallback(
    (sessionId: string, client: TokimekiViewerClient | null) => {
      if (client === null) {
        liveClientsRef.current.delete(sessionId);
      } else {
        liveClientsRef.current.set(sessionId, client);
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerOpen]);

  const handleExportBackup = () => {
    const json = store.exportBackup();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "tokimeki-workspace-backup.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice("Exported local backup (JSON)");
  };

  const handleLoadDemo = () => {
    store.loadDemoData();
    showNotice("Loaded interactive demo workspaces");
  };

  const handleClearAllLocal = () => {
    store.clearAllLocal();
    showNotice("Cleared local storage");
  };

  const handleSpawnShell = async (parentId: string, options: SpawnShellOptions) => {
    const parent = store.sessionById.get(parentId);
    if (!parent) return;
    if (parent.isMock) {
      store.spawnMockChildShell(parentId, options);
      showNotice("Spawned sibling shell session");
      return;
    }
    const client = liveClientsRef.current.get(parentId);
    if (!client) {
      showNotice("Parent session is not connected");
      return;
    }
    showNotice("Requesting host to spawn shell…");
    const outcome = await client.spawnShell({
      shell: options.shell,
      cwd: options.cwd,
      ...(options.label.length > 0 ? { label: options.label } : {}),
    });
    if (!outcome.ok) {
      showNotice(outcome.error);
      return;
    }
    const childPasscodeRequired = outcome.passcodeRequired ?? parent.passcodeRequired;
    if (childPasscodeRequired) {
      const parentPasscode = readRememberedPasscode(parent.code).value;
      if (parentPasscode !== null) {
        rememberPasscode(outcome.code, parentPasscode);
      }
    }
    store.attachSpawnedChild(
      parentId,
      {
        code: outcome.code,
        sessionSlug: outcome.session,
        ...(options.label.length > 0 ? { label: options.label } : {}),
        mode: outcome.mode,
        passcodeRequired: childPasscodeRequired,
        ...(outcome.expiresAt !== undefined ? { expiresAt: outcome.expiresAt } : {}),
        shellKind: options.shell === "default" ? "shell" : options.shell,
      },
      options.target,
    );
    showNotice(`Spawned ${outcome.session}`);
  };

  const liveCount = store.workspaceSessions.filter((s) => s.status === "live").length;
  const { activeWorkspace } = store;

  const dialogTargetWorkspace =
    (newSessionState !== null
      ? store.visibleWorkspaces.find((w) => w.id === newSessionState.workspaceId)
      : null) ?? activeWorkspace;

  const openNewSession = (tab: NewSessionTab = "attach", workspaceId?: string) => {
    setNewSessionState({
      workspaceId: workspaceId ?? activeWorkspace.id,
      tab,
    });
  };

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-background text-foreground">
      {/* Desktop sidebar (>= lg) */}
      {desktopSidebarOpen && (
        <div className="hidden h-full w-[280px] shrink-0 lg:block">
          <WorkbenchSidebar
            workspaces={store.visibleWorkspaces}
            activeWorkspace={activeWorkspace}
            sessionsByWorkspace={store.sessionsByWorkspace}
            history={store.state.history}
            userNamespace={resolvedNamespace}
            onToggleWorkspaceCollapse={store.toggleWorkspaceCollapse}
            onSetAllWorkspacesCollapsed={store.setAllWorkspacesCollapsed}
            onCreateWorkspace={store.createWorkspace}
            onDeleteWorkspace={store.deleteWorkspace}
            onOpenAttachDialog={(wsId) => openNewSession("attach", wsId)}
            onAssignToPane={store.assignSessionToPane}
            onToggleConnection={store.toggleSessionConnection}
            onRequestSpawnShell={setSpawnTarget}
            onRemoveSession={store.removeSessionToHistory}
            onRestoreHistory={store.restoreHistorySession}
            onClearHistory={store.clearHistory}
            onDisconnectAll={store.disconnectAllInWorkspace}
            onExportBackup={handleExportBackup}
            onResetDemo={handleLoadDemo}
            onClearAllLocal={handleClearAllLocal}
            onDragStateChange={setDraggingSessionId}
          />
        </div>
      )}

      {/* Mobile & tablet drawer sidebar (< lg) */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Workspaces and sessions drawer"
        >
          <div
            className="fixed inset-0 bg-black/65"
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 h-full w-[300px] max-w-[86vw] shadow-2xl">
            <WorkbenchSidebar
              workspaces={store.visibleWorkspaces}
              activeWorkspace={activeWorkspace}
              sessionsByWorkspace={store.sessionsByWorkspace}
              history={store.state.history}
              userNamespace={resolvedNamespace}
              onToggleWorkspaceCollapse={store.toggleWorkspaceCollapse}
              onSetAllWorkspacesCollapsed={store.setAllWorkspacesCollapsed}
              onCreateWorkspace={store.createWorkspace}
              onDeleteWorkspace={store.deleteWorkspace}
              onOpenAttachDialog={(wsId) => {
                setMobileDrawerOpen(false);
                openNewSession("attach", wsId);
              }}
              onAssignToPane={store.assignSessionToPane}
              onToggleConnection={store.toggleSessionConnection}
              onRequestSpawnShell={(session) => {
                setMobileDrawerOpen(false);
                setSpawnTarget(session);
              }}
              onRemoveSession={store.removeSessionToHistory}
              onRestoreHistory={store.restoreHistorySession}
              onClearHistory={store.clearHistory}
              onDisconnectAll={store.disconnectAllInWorkspace}
              onExportBackup={handleExportBackup}
              onResetDemo={handleLoadDemo}
              onClearAllLocal={handleClearAllLocal}
              onDragStateChange={setDraggingSessionId}
              onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main right area */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-[hsl(222_47%_7%)] px-2.5 sm:px-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open workspaces sidebar"
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <Menu className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setDesktopSidebarOpen((v) => !v)}
              aria-label={desktopSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              title={desktopSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              className="hidden size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
            >
              {desktopSidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </button>

            <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
              {activeWorkspace.name}
            </h1>

            <span className="hidden shrink-0 items-center gap-1 rounded-md border border-border/80 bg-card px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground sm:inline-flex">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {liveCount}/{store.workspaceSessions.length}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div
              role="group"
              aria-label="Split layout"
              className="inline-flex items-center rounded-md border border-border bg-card p-0.5"
            >
              {LAYOUT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = activeWorkspace.layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    aria-label={opt.label}
                    title={opt.label}
                    onClick={() => store.setLayoutMode(opt.id)}
                    className={cn(
                      "inline-flex size-7 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary/20 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => openNewSession("attach")}
              aria-label="New session (Attach / Host)"
              title="New session (Attach / Host)"
              className="inline-flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleLoadDemo}
              title="Load interactive demo"
              aria-label="Load interactive demo"
              className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
            </button>

            <a
              href={TOKIMEKI_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="tokimeki on GitHub (opens in a new tab)"
              title="tokimeki on GitHub"
              className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GithubMark className="size-3.5" />
            </a>
          </div>
        </header>

        {/* Mobile & tablet quick session strip */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border/80 bg-[hsl(222_47%_6%)] px-2.5 py-1.5 lg:hidden">
          {store.workspaceSessions.map((item) => {
            const visibleSlots = visibleSlotsForLayout(activeWorkspace.layout);
            const mounted = visibleSlots.some((s) => activeWorkspace.panes[s] === item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => store.assignSessionToPane(item.id, activeWorkspace.focusedPane)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                  mounted
                    ? "border-primary/50 bg-primary/15 text-foreground"
                    : "border-border/80 bg-card text-muted-foreground active:bg-muted",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    item.status === "live" && "bg-emerald-400",
                    item.status === "passcode-locked" && "bg-amber-400",
                    item.status === "connecting" && "bg-amber-400",
                    item.status === "offline" && "bg-slate-500",
                  )}
                  aria-hidden="true"
                />
                <span className="max-w-[130px] truncate">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => openNewSession("attach")}
            aria-label="Attach new session"
            title="New session"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground active:bg-muted"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Multi-pane terminal canvas */}
        <SplitCanvas
          workspace={activeWorkspace}
          sessionById={store.sessionById}
          workspaceSessions={
            store.workspaceSessions.length > 0 ? store.workspaceSessions : store.state.sessions
          }
          transcripts={store.transcripts}
          draggingSessionId={draggingSessionId}
          isTouchDevice={isTouchDevice}
          onSetLayout={store.setLayoutMode}
          onSetSplitRatio={store.setSplitRatio}
          onSetSplitRatioY={store.setSplitRatioY}
          onSetCol3Ratios={store.setCol3Ratios}
          onFocusPane={store.setFocusedPane}
          onDropSession={(sessionId, slot, autoLayout) =>
            store.assignSessionToPane(sessionId, slot, autoLayout, false)
          }
          onClosePane={store.clearPane}
          onToggleConnection={store.toggleSessionConnection}
          onUnlockPasscode={store.unlockPasscodeSession}
          onRequestSpawnShell={setSpawnTarget}
          onRunCommand={store.runTerminalCommand}
          onUpdateSessionMeta={store.updateSessionMeta}
          onRegisterLiveClient={registerLiveClient}
          onOpenAttach={() => openNewSession("attach")}
          onOpenHost={() => openNewSession("host")}
          onLoadDemo={handleLoadDemo}
        />

        {notice !== null && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed bottom-4 right-4 z-50 rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground shadow-lg"
          >
            {notice}
          </div>
        )}
      </main>

      <NewSessionDialog
        open={newSessionState !== null}
        initialTab={newSessionState?.tab ?? "attach"}
        sharedInviteCode={sharedAttachCode}
        workspaceId={dialogTargetWorkspace.id}
        workspaceName={dialogTargetWorkspace.name}
        onClose={() => setNewSessionState(null)}
        onAttach={(draft) => {
          const item = store.attachSession(draft);
          showNotice(`Attached "${item.label}"`);
        }}
      />

      <SpawnShellDialog
        parentSession={spawnTarget}
        onClose={() => setSpawnTarget(null)}
        onSpawn={(parentId, options) => {
          void handleSpawnShell(parentId, options);
        }}
      />
    </div>
  );
}
