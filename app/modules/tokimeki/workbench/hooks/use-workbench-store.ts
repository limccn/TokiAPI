// Multi-session workbench local state hook (100% browser localStorage, zero remote sync/telemetry).
// Supports real WebSocket sessions, seamless #import=<code> handoff from /#t-<code> & /tokimeki,
// optional interactive demo mode, collapsible workspaces, and 5 split layouts (1/2/3/4 panes).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearAllRememberedPasscodes,
  forgetPasscodeValue,
} from "../../viewer/passcode-store";
import type { WorkspaceHandoffPayload } from "../handoff";
import {
  buildInitialTranscript,
  createAnonymousWorkspace,
  createNamespaceSeedSessions,
  createNamespaceWorkspace,
  DEFAULT_COL3_RATIOS,
  evaluateMockCommand,
  makeLine,
} from "../mock-data";
import {
  clearWorkbenchState,
  exportWorkbenchBackup,
  generateLocalId,
  generateMockInviteCode,
  loadDemoWorkbenchState,
  loadWorkbenchState,
  parseWorkbenchBackup,
  saveWorkbenchState,
  sortWorkspaces,
} from "../storage";
import {
  ANONYMOUS_WORKSPACE_ID,
  ANONYMOUS_WORKSPACE_NAME,
  NAMESPACE_WORKSPACE_ID,
  visibleSlotsForLayout,
  type LocalSessionItem,
  type PaneSlot,
  type SessionConnectionStatus,
  type SessionHistoryItem,
  type SessionRoleMode,
  type SpawnShellOptions,
  type SplitLayoutMode,
  type TerminalLine,
  type WorkbenchPersistedState,
  type WorkbenchWorkspace,
  type WorkspacePanes,
} from "../types";

export interface AttachSessionDraft {
  readonly workspaceId?: string;
  readonly label: string;
  readonly code: string;
  readonly sessionSlug?: string;
  readonly mode: SessionRoleMode;
  readonly passcodeRequired: boolean;
  readonly expiresAt?: string;
  readonly shellKind?: string;
  readonly supportsSpawn?: boolean;
  readonly isMock?: boolean;
  readonly targetPane?: PaneSlot | "auto";
}

export interface SessionMetaPatch {
  readonly sessionSlug?: string;
  readonly label?: string;
  readonly mode?: SessionRoleMode;
  readonly passcodeRequired?: boolean;
  readonly expiresAt?: string;
  readonly supportsSpawn?: boolean;
  readonly allowedSpawnShells?: readonly string[];
  readonly status?: SessionConnectionStatus;
}

export interface WorkbenchAuthIdentity {
  readonly signedIn: boolean;
  readonly namespace: string | null;
}

function mountChildInWorkspace(
  ws: WorkbenchWorkspace,
  childId: string,
  parentId: string,
  target: SpawnShellOptions["target"],
): WorkbenchWorkspace {
  if (target === "sidebar-only") return ws;
  if (target === "p1") {
    return {
      ...ws,
      collapsed: false,
      panes: { ...ws.panes, p1: childId },
      focusedPane: "p1",
    };
  }
  if (target === "p2") {
    return {
      ...ws,
      collapsed: false,
      layout: ws.layout === "single" ? "split-horizontal" : ws.layout,
      panes: { ...ws.panes, p2: childId },
      focusedPane: "p2",
    };
  }
  const visible = visibleSlotsForLayout(ws.layout);
  const emptySlot = visible.find((s) => ws.panes[s] === null);
  if (emptySlot !== undefined) {
    return {
      ...ws,
      collapsed: false,
      panes: { ...ws.panes, [emptySlot]: childId },
      focusedPane: emptySlot,
    };
  }
  if (ws.layout === "single") {
    return {
      ...ws,
      collapsed: false,
      layout: "split-horizontal",
      panes: { ...ws.panes, p2: childId },
      focusedPane: "p2",
    };
  }
  if (ws.layout === "split-horizontal" || ws.layout === "split-vertical") {
    return {
      ...ws,
      collapsed: false,
      layout: "split-3col",
      panes: { ...ws.panes, p3: childId },
      focusedPane: "p3",
    };
  }
  if (ws.layout === "split-3col") {
    return {
      ...ws,
      collapsed: false,
      layout: "grid-2x2",
      panes: { ...ws.panes, p4: childId },
      focusedPane: "p4",
    };
  }
  const nextSlot: PaneSlot = ws.panes.p1 === parentId ? "p2" : "p4";
  return {
    ...ws,
    collapsed: false,
    panes: { ...ws.panes, [nextSlot]: childId },
    focusedPane: nextSlot,
  };
}

export function useWorkbenchStore(
  initialImport: WorkspaceHandoffPayload | null,
  identity: WorkbenchAuthIdentity,
) {
  const [state, setState] = useState<WorkbenchPersistedState>(() => loadWorkbenchState());
  const [transcripts, setTranscripts] = useState<Record<string, TerminalLine[]>>(() => {
    const map: Record<string, TerminalLine[]> = {};
    for (const session of state.sessions) {
      if (session.isMock) {
        map[session.id] = buildInitialTranscript(session);
      }
    }
    return map;
  });
  const userPickedWorkspaceRef = useRef(false);

  useEffect(() => {
    saveWorkbenchState(state);
  }, [state]);

  // Sync signed-in namespace default workspace (signed-in -> namespace + Anonymous; guest -> Anonymous).
  useEffect(() => {
    if (identity.signedIn && identity.namespace) {
      const ns = identity.namespace;
      setState((prev) => {
        const existingNs = prev.workspaces.find(
          (w) => w.id === NAMESPACE_WORKSPACE_ID || w.kind === "namespace",
        );
        const hasAnon = prev.workspaces.some(
          (w) => w.id === ANONYMOUS_WORKSPACE_ID || w.kind === "anonymous",
        );
        const isDemoMode = prev.sessions.some((s) => s.isMock === true);

        let nextWorkspaces = [...prev.workspaces];
        let nextSessions = [...prev.sessions];

        if (!existingNs) {
          const nsWs = createNamespaceWorkspace(ns, !isDemoMode);
          if (isDemoMode) {
            const hasAnyNsSession = nextSessions.some(
              (s) => s.workspaceId === NAMESPACE_WORKSPACE_ID,
            );
            if (!hasAnyNsSession) {
              nextSessions = [...createNamespaceSeedSessions(ns), ...nextSessions];
            }
          }
          nextWorkspaces = [nsWs, ...nextWorkspaces];
        } else if (existingNs.name !== ns) {
          nextWorkspaces = nextWorkspaces.map((w) =>
            w.id === existingNs.id ? { ...w, name: ns } : w,
          );
        }

        if (!hasAnon) {
          nextWorkspaces = [...nextWorkspaces, createAnonymousWorkspace(!isDemoMode)];
        }

        nextWorkspaces = sortWorkspaces(nextWorkspaces);

        const shouldActivateNamespace =
          !userPickedWorkspaceRef.current &&
          initialImport === null &&
          (prev.activeWorkspaceId === ANONYMOUS_WORKSPACE_ID || !existingNs);

        const nextActiveId = shouldActivateNamespace
          ? NAMESPACE_WORKSPACE_ID
          : prev.activeWorkspaceId;

        if (
          existingNs &&
          existingNs.name === ns &&
          hasAnon &&
          nextActiveId === prev.activeWorkspaceId
        ) {
          return prev;
        }

        return {
          ...prev,
          activeWorkspaceId: nextActiveId,
          workspaces: nextWorkspaces,
          sessions: nextSessions,
        };
      });
      return;
    }

    if (!identity.signedIn) {
      setState((prev) => {
        if (prev.activeWorkspaceId !== NAMESPACE_WORKSPACE_ID) return prev;
        return {
          ...prev,
          activeWorkspaceId: ANONYMOUS_WORKSPACE_ID,
        };
      });
    }
  }, [identity.namespace, identity.signedIn, initialImport]);

  // Seed mock transcripts only for mock sessions
  useEffect(() => {
    setTranscripts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const session of state.sessions) {
        if (session.isMock && !next[session.id]) {
          next[session.id] = buildInitialTranscript(session);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [state.sessions]);

  // Seamless handoff from /#t-<code> or /tokimeki (#import=<code> + sessionStorage metadata)
  useEffect(() => {
    if (!initialImport) return;
    userPickedWorkspaceRef.current = true;
    setState((prev) => {
      const existing = prev.sessions.find((s) => s.code === initialImport.code);
      if (existing) {
        const updated = prev.sessions.map((s) =>
          s.id === existing.id
            ? {
                ...s,
                ...(initialImport.session ? { sessionSlug: initialImport.session } : {}),
                ...(initialImport.mode ? { mode: initialImport.mode } : {}),
                ...(initialImport.expiresAt ? { expiresAt: initialImport.expiresAt } : {}),
                ...(initialImport.passcodeRequired !== undefined
                  ? { passcodeRequired: initialImport.passcodeRequired }
                  : {}),
                status: "connecting" as const,
                isMock: false,
                lastConnectedAt: Date.now(),
              }
            : s,
        );
        return {
          ...prev,
          activeWorkspaceId: existing.workspaceId,
          sessions: updated,
          workspaces: prev.workspaces.map((ws) =>
            ws.id === existing.workspaceId
              ? {
                  ...ws,
                  collapsed: false,
                  panes: { ...ws.panes, p1: existing.id },
                  focusedPane: "p1",
                }
              : ws,
          ),
        };
      }
      const now = Date.now();
      const targetWsId = prev.workspaces.some((w) => w.id === prev.activeWorkspaceId)
        ? prev.activeWorkspaceId
        : ANONYMOUS_WORKSPACE_ID;
      const label =
        initialImport.session ?? `Session · ${initialImport.code.slice(0, 6)}`;
      const newSession: LocalSessionItem = {
        id: generateLocalId("sess"),
        workspaceId: targetWsId,
        label,
        code: initialImport.code,
        sessionSlug: initialImport.session ?? `t-${initialImport.code.slice(0, 8)}`,
        mode: initialImport.mode ?? "viewer",
        passcodeRequired: initialImport.passcodeRequired ?? false,
        ...(initialImport.expiresAt !== undefined ? { expiresAt: initialImport.expiresAt } : {}),
        supportsSpawn: false,
        status: "connecting",
        createdAt: now,
        lastConnectedAt: now,
        isMock: false,
      };
      return {
        ...prev,
        activeWorkspaceId: targetWsId,
        sessions: [newSession, ...prev.sessions],
        workspaces: prev.workspaces.map((ws) =>
          ws.id === targetWsId
            ? {
                ...ws,
                collapsed: false,
                panes: { ...ws.panes, p1: newSession.id },
                focusedPane: "p1",
              }
            : ws,
        ),
      };
    });
  }, [initialImport]);

  const visibleWorkspaces = useMemo<readonly WorkbenchWorkspace[]>(() => {
    const filtered = identity.signedIn
      ? state.workspaces
      : state.workspaces.filter(
          (w) => w.kind !== "namespace" && w.id !== NAMESPACE_WORKSPACE_ID,
        );
    return sortWorkspaces(filtered);
  }, [identity.signedIn, state.workspaces]);

  const defaultWorkspaceId = identity.signedIn
    ? NAMESPACE_WORKSPACE_ID
    : ANONYMOUS_WORKSPACE_ID;

  const activeWorkspace = useMemo<WorkbenchWorkspace>(() => {
    return (
      visibleWorkspaces.find((w) => w.id === state.activeWorkspaceId) ??
      visibleWorkspaces[0] ?? {
        id: ANONYMOUS_WORKSPACE_ID,
        name: ANONYMOUS_WORKSPACE_NAME,
        kind: "anonymous",
        collapsed: false,
        layout: "single",
        splitRatio: 0.5,
        splitRatioY: 0.5,
        col3Ratios: DEFAULT_COL3_RATIOS,
        panes: { p1: null, p2: null, p3: null, p4: null },
        focusedPane: "p1",
        createdAt: Date.now(),
      }
    );
  }, [state.activeWorkspaceId, visibleWorkspaces]);

  const workspaceSessions = useMemo(
    () => state.sessions.filter((s) => s.workspaceId === activeWorkspace.id),
    [state.sessions, activeWorkspace.id],
  );

  const sessionsByWorkspace = useMemo(() => {
    const map = new Map<string, LocalSessionItem[]>();
    for (const s of state.sessions) {
      const list = map.get(s.workspaceId) ?? [];
      list.push(s);
      map.set(s.workspaceId, list);
    }
    return map;
  }, [state.sessions]);

  const sessionById = useMemo(() => {
    const map = new Map<string, LocalSessionItem>();
    for (const s of state.sessions) map.set(s.id, s);
    return map;
  }, [state.sessions]);

  const updateActiveWorkspace = useCallback(
    (updater: (ws: WorkbenchWorkspace) => WorkbenchWorkspace) => {
      setState((prev) => ({
        ...prev,
        workspaces: prev.workspaces.map((ws) =>
          ws.id === activeWorkspace.id ? updater(ws) : ws,
        ),
      }));
    },
    [activeWorkspace.id],
  );

  const updateSessionMeta = useCallback((sessionId: string, patch: SessionMetaPatch) => {
    setState((prev) => {
      let changed = false;
      const sessions = prev.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const next: LocalSessionItem = {
          ...s,
          ...(patch.sessionSlug !== undefined ? { sessionSlug: patch.sessionSlug } : {}),
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
          ...(patch.passcodeRequired !== undefined
            ? { passcodeRequired: patch.passcodeRequired }
            : {}),
          ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
          ...(patch.supportsSpawn !== undefined ? { supportsSpawn: patch.supportsSpawn } : {}),
          ...(patch.allowedSpawnShells !== undefined
            ? { allowedSpawnShells: patch.allowedSpawnShells }
            : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.status === "live" ? { lastConnectedAt: Date.now() } : {}),
        };
        const shellsEqual =
          next.allowedSpawnShells === s.allowedSpawnShells ||
          (Array.isArray(next.allowedSpawnShells) &&
            Array.isArray(s.allowedSpawnShells) &&
            next.allowedSpawnShells.length === s.allowedSpawnShells.length &&
            next.allowedSpawnShells.every((v, i) => v === s.allowedSpawnShells?.[i]));
        if (
          next.sessionSlug === s.sessionSlug &&
          next.label === s.label &&
          next.mode === s.mode &&
          next.passcodeRequired === s.passcodeRequired &&
          next.expiresAt === s.expiresAt &&
          next.supportsSpawn === s.supportsSpawn &&
          shellsEqual &&
          next.status === s.status
        ) {
          return s;
        }
        changed = true;
        return next;
      });
      return changed ? { ...prev, sessions } : prev;
    });
  }, []);

  const selectWorkspace = useCallback((workspaceId: string) => {
    userPickedWorkspaceRef.current = true;
    setState((prev) =>
      prev.workspaces.some((w) => w.id === workspaceId)
        ? { ...prev, activeWorkspaceId: workspaceId }
        : prev,
    );
  }, []);

  const toggleWorkspaceCollapse = useCallback((workspaceId: string) => {
    userPickedWorkspaceRef.current = true;
    setState((prev) => ({
      ...prev,
      activeWorkspaceId: workspaceId,
      workspaces: prev.workspaces.map((ws) =>
        ws.id === workspaceId ? { ...ws, collapsed: !ws.collapsed } : ws,
      ),
    }));
  }, []);

  const setAllWorkspacesCollapsed = useCallback((collapsed: boolean) => {
    setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((ws) => ({ ...ws, collapsed })),
    }));
  }, []);

  const createWorkspace = useCallback((rawName: string) => {
    const name = rawName.trim();
    if (name.length === 0) return;
    userPickedWorkspaceRef.current = true;
    const ws: WorkbenchWorkspace = {
      id: generateLocalId("ws"),
      name,
      kind: "custom",
      collapsed: false,
      layout: "single",
      splitRatio: 0.5,
      splitRatioY: 0.5,
      col3Ratios: DEFAULT_COL3_RATIOS,
      panes: { p1: null, p2: null, p3: null, p4: null },
      focusedPane: "p1",
      createdAt: Date.now(),
    };
    setState((prev) => ({
      ...prev,
      activeWorkspaceId: ws.id,
      workspaces: sortWorkspaces([...prev.workspaces, ws]),
    }));
  }, []);

  const deleteWorkspace = useCallback(
    (workspaceId: string) => {
      setState((prev) => {
        const target = prev.workspaces.find((w) => w.id === workspaceId);
        if (!target || target.kind !== "custom") return prev;
        const remaining = prev.workspaces.filter((w) => w.id !== workspaceId);
        const removedSessions = prev.sessions.filter((s) => s.workspaceId === workspaceId);
        for (const removed of removedSessions) {
          forgetPasscodeValue(removed.code);
        }
        const archivedHistory: SessionHistoryItem[] = removedSessions.map((s) => ({
            id: generateLocalId("hist"),
            label: s.label,
            code: s.code,
            sessionSlug: s.sessionSlug,
            mode: s.mode,
            lastWorkspaceName: target.name,
            ...(s.expiresAt !== undefined ? { expiresAt: s.expiresAt } : {}),
            lastConnectedAt: s.lastConnectedAt,
          }));
        const nextActive =
          prev.activeWorkspaceId === workspaceId
            ? defaultWorkspaceId
            : prev.activeWorkspaceId;
        return {
          ...prev,
          activeWorkspaceId: nextActive,
          workspaces: remaining,
          sessions: prev.sessions.filter((s) => s.workspaceId !== workspaceId),
          history: [...archivedHistory, ...prev.history].slice(0, 40),
        };
      });
    },
    [defaultWorkspaceId],
  );

  const setLayoutMode = useCallback(
    (mode: SplitLayoutMode) => {
      updateActiveWorkspace((ws) => {
        const slots = visibleSlotsForLayout(mode);
        const nextPanes: Record<PaneSlot, string | null> = { ...ws.panes };
        const used = new Set<string>();
        for (const slot of slots) {
          const id = nextPanes[slot];
          if (id !== null && sessionById.has(id) && !used.has(id)) {
            used.add(id);
          } else {
            nextPanes[slot] = null;
          }
        }
        const pool = [...workspaceSessions, ...state.sessions];
        for (const slot of slots) {
          if (nextPanes[slot] === null) {
            const candidate = pool.find((s) => !used.has(s.id));
            if (candidate) {
              nextPanes[slot] = candidate.id;
              used.add(candidate.id);
            }
          }
        }
        const focusedValid = slots.includes(ws.focusedPane);
        return {
          ...ws,
          layout: mode,
          panes: nextPanes as WorkspacePanes,
          focusedPane: focusedValid ? ws.focusedPane : "p1",
        };
      });
    },
    [sessionById, state.sessions, updateActiveWorkspace, workspaceSessions],
  );

  const setSplitRatio = useCallback(
    (ratio: number) => {
      const clamped = Math.min(0.75, Math.max(0.25, ratio));
      updateActiveWorkspace((ws) => ({ ...ws, splitRatio: clamped }));
    },
    [updateActiveWorkspace],
  );

  const setSplitRatioY = useCallback(
    (ratio: number) => {
      const clamped = Math.min(0.75, Math.max(0.25, ratio));
      updateActiveWorkspace((ws) => ({ ...ws, splitRatioY: clamped }));
    },
    [updateActiveWorkspace],
  );

  const setCol3Ratios = useCallback(
    (ratios: readonly [number, number, number]) => {
      const min = 0.18;
      const r0 = Math.max(min, ratios[0]);
      const r1 = Math.max(min, ratios[1]);
      const r2 = Math.max(min, ratios[2]);
      const sum = r0 + r1 + r2;
      const normalized: readonly [number, number, number] = [r0 / sum, r1 / sum, r2 / sum];
      updateActiveWorkspace((ws) => ({ ...ws, col3Ratios: normalized }));
    },
    [updateActiveWorkspace],
  );

  const setFocusedPane = useCallback(
    (slot: PaneSlot) => {
      updateActiveWorkspace((ws) => ({ ...ws, focusedPane: slot }));
    },
    [updateActiveWorkspace],
  );

  const assignSessionToPane = useCallback(
    (
      sessionId: string,
      slot: PaneSlot,
      autoLayout?: SplitLayoutMode,
      switchToOwnerWorkspace = false,
    ) => {
      const targetSession = sessionById.get(sessionId);
      const targetWsId =
        switchToOwnerWorkspace && targetSession ? targetSession.workspaceId : activeWorkspace.id;
      if (switchToOwnerWorkspace && targetSession) {
        userPickedWorkspaceRef.current = true;
      }

      setState((prev) => ({
        ...prev,
        activeWorkspaceId: targetWsId,
        workspaces: prev.workspaces.map((ws) => {
          if (ws.id !== targetWsId) return ws;
          let nextLayout = autoLayout ?? ws.layout;
          if (!autoLayout) {
            if (slot === "p2" && nextLayout === "single") nextLayout = "split-horizontal";
            else if (slot === "p3" && nextLayout !== "split-3col" && nextLayout !== "grid-2x2") {
              nextLayout = "split-3col";
            } else if (slot === "p4") {
              nextLayout = "grid-2x2";
            }
          }
          const visible = visibleSlotsForLayout(nextLayout);
          const nextPanes: Record<PaneSlot, string | null> = { ...ws.panes };
          const existingSlot = visible.find((s) => s !== slot && nextPanes[s] === sessionId);
          if (existingSlot) {
            nextPanes[existingSlot] = nextPanes[slot];
          }
          nextPanes[slot] = sessionId;
          return {
            ...ws,
            collapsed: false,
            layout: nextLayout,
            panes: nextPanes as WorkspacePanes,
            focusedPane: slot,
          };
        }),
      }));
    },
    [activeWorkspace.id, sessionById],
  );

  const clearPane = useCallback(
    (slot: PaneSlot) => {
      updateActiveWorkspace((ws) => {
        if (ws.layout === "split-horizontal" || ws.layout === "split-vertical") {
          const remaining = slot === "p1" ? ws.panes.p2 : ws.panes.p1;
          return {
            ...ws,
            layout: "single",
            panes: { ...ws.panes, p1: remaining, p2: null },
            focusedPane: "p1",
          };
        }
        return {
          ...ws,
          panes: { ...ws.panes, [slot]: null },
        };
      });
    },
    [updateActiveWorkspace],
  );

  const attachSession = useCallback(
    (draft: AttachSessionDraft) => {
      const now = Date.now();
      const targetWsId = draft.workspaceId ?? activeWorkspace.id;
      const isMock = draft.isMock === true;
      const code = draft.code.trim() || generateMockInviteCode();
      const slug =
        draft.sessionSlug?.trim() ||
        `t-${code.slice(0, 8)}`;
      const newItem: LocalSessionItem = {
        id: generateLocalId("sess"),
        workspaceId: targetWsId,
        label: draft.label.trim() || slug,
        code,
        sessionSlug: slug,
        mode: draft.mode,
        passcodeRequired: draft.passcodeRequired,
        ...(draft.expiresAt !== undefined ? { expiresAt: draft.expiresAt } : {}),
        ...(draft.shellKind !== undefined ? { shellKind: draft.shellKind } : {}),
        supportsSpawn: draft.supportsSpawn ?? false,
        status: isMock
          ? draft.passcodeRequired
            ? "passcode-locked"
            : "live"
          : draft.passcodeRequired
            ? "passcode-locked"
            : "connecting",
        createdAt: now,
        lastConnectedAt: now,
        isMock,
      };

      userPickedWorkspaceRef.current = true;
      setState((prev) => ({
        ...prev,
        activeWorkspaceId: targetWsId,
        sessions: [newItem, ...prev.sessions],
        workspaces: prev.workspaces.map((ws) => {
          if (ws.id !== targetWsId) return ws;
          const visible = visibleSlotsForLayout(ws.layout);
          const emptyVisible = visible.find((s) => ws.panes[s] === null);
          const targetSlot: PaneSlot =
            draft.targetPane && draft.targetPane !== "auto"
              ? draft.targetPane
              : (emptyVisible ?? ws.focusedPane);
          return {
            ...ws,
            collapsed: false,
            panes: { ...ws.panes, [targetSlot]: newItem.id },
            focusedPane: targetSlot,
          };
        }),
      }));
      return newItem;
    },
    [activeWorkspace.id],
  );

  const attachSpawnedChild = useCallback(
    (
      parentSessionId: string,
      child: {
        readonly code: string;
        readonly sessionSlug: string;
        readonly label?: string;
        readonly mode: SessionRoleMode;
        readonly passcodeRequired?: boolean;
        readonly expiresAt?: string;
        readonly shellKind?: string;
      },
      target: SpawnShellOptions["target"],
    ) => {
      const parent = sessionById.get(parentSessionId);
      if (!parent) return;
      const now = Date.now();
      const childSession: LocalSessionItem = {
        id: generateLocalId("sess"),
        workspaceId: parent.workspaceId,
        label: child.label?.trim() || child.sessionSlug,
        code: child.code,
        sessionSlug: child.sessionSlug,
        mode: child.mode,
        passcodeRequired: child.passcodeRequired ?? parent.passcodeRequired,
        ...(child.expiresAt !== undefined ? { expiresAt: child.expiresAt } : {}),
        parentSessionId: parent.id,
        ...(child.shellKind !== undefined ? { shellKind: child.shellKind } : {}),
        supportsSpawn: false,
        status: "connecting",
        createdAt: now,
        lastConnectedAt: now,
        isMock: false,
      };

      setState((prev) => ({
        ...prev,
        sessions: [...prev.sessions, childSession],
        workspaces: prev.workspaces.map((ws) => {
          const isOwner = ws.id === parent.workspaceId;
          const isActive = ws.id === prev.activeWorkspaceId;
          if (!isOwner && !isActive) return ws;
          const expanded = isOwner ? { ...ws, collapsed: false } : ws;
          if (!isActive) return expanded;
          return mountChildInWorkspace(expanded, childSession.id, parent.id, target);
        }),
      }));
    },
    [sessionById],
  );

  const removeSessionToHistory = useCallback((sessionId: string) => {
    setState((prev) => {
      const target = prev.sessions.find((s) => s.id === sessionId);
      if (!target) return prev;
      forgetPasscodeValue(target.code);
      const wsName =
        prev.workspaces.find((w) => w.id === target.workspaceId)?.name ??
        ANONYMOUS_WORKSPACE_NAME;
      const historyItem: SessionHistoryItem = {
        id: generateLocalId("hist"),
        label: target.label,
        code: target.code,
        sessionSlug: target.sessionSlug,
        mode: target.mode,
        lastWorkspaceName: wsName,
        ...(target.expiresAt !== undefined ? { expiresAt: target.expiresAt } : {}),
        lastConnectedAt: target.lastConnectedAt,
      };
      return {
        ...prev,
        sessions: prev.sessions.filter((s) => s.id !== sessionId),
        history: [
          historyItem,
          ...prev.history.filter((h) => h.code !== target.code),
        ].slice(0, 40),
        workspaces: prev.workspaces.map((ws) => ({
          ...ws,
          panes: {
            p1: ws.panes.p1 === sessionId ? null : ws.panes.p1,
            p2: ws.panes.p2 === sessionId ? null : ws.panes.p2,
            p3: ws.panes.p3 === sessionId ? null : ws.panes.p3,
            p4: ws.panes.p4 === sessionId ? null : ws.panes.p4,
          },
        })),
      };
    });
  }, []);

  const restoreHistorySession = useCallback(
    (historyId: string) => {
      const item = state.history.find((h) => h.id === historyId);
      if (!item) return;
      attachSession({
        workspaceId: activeWorkspace.id,
        label: item.label,
        code: item.code,
        sessionSlug: item.sessionSlug,
        mode: item.mode,
        passcodeRequired: false,
        ...(item.expiresAt !== undefined ? { expiresAt: item.expiresAt } : {}),
        isMock: false,
      });
      setState((prev) => ({
        ...prev,
        history: prev.history.filter((h) => h.id !== historyId),
      }));
    },
    [activeWorkspace.id, attachSession, state.history],
  );

  const clearHistory = useCallback(() => {
    setState((prev) => ({ ...prev, history: [] }));
  }, []);

  const toggleSessionConnection = useCallback((sessionId: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        if (s.status === "live" || s.status === "connecting") {
          return { ...s, status: "offline" };
        }
        return {
          ...s,
          status: s.isMock
            ? s.passcodeRequired
              ? "passcode-locked"
              : "live"
            : "connecting",
          lastConnectedAt: Date.now(),
        };
      }),
    }));
  }, []);

  const unlockPasscodeSession = useCallback((sessionId: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.id === sessionId
          ? { ...s, status: "live", lastConnectedAt: Date.now() }
          : s,
      ),
    }));
    setTranscripts((prev) => ({
      ...prev,
      [sessionId]: [
        ...(prev[sessionId] ?? []),
        makeLine("Passcode verified (kept in tab memory only, never persisted).", "success"),
      ],
    }));
  }, []);

  const disconnectAllInWorkspace = useCallback(() => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.workspaceId === activeWorkspace.id &&
        (s.status === "live" || s.status === "connecting")
          ? { ...s, status: "offline" }
          : s,
      ),
    }));
  }, [activeWorkspace.id]);

  /** Mock-only simulation of protocol v1.2 `spawn-shell`. */
  const spawnMockChildShell = useCallback(
    (parentSessionId: string, options: SpawnShellOptions) => {
      const parent = sessionById.get(parentSessionId);
      if (!parent) return;
      const now = Date.now();
      const childIndex =
        state.sessions.filter((s) => s.parentSessionId === parentSessionId).length + 1;
      const shellName = options.shell === "default" ? "zsh" : options.shell;
      const childCode = generateMockInviteCode();
      const childSlug = `${parent.sessionSlug}-sh-${childIndex}`;
      const childSession: LocalSessionItem = {
        id: generateLocalId("sess"),
        workspaceId: parent.workspaceId,
        label: options.label.trim() || `${shellName} · child-${childIndex}`,
        code: childCode,
        sessionSlug: childSlug,
        mode: "viewer",
        passcodeRequired: parent.passcodeRequired,
        ...(parent.expiresAt !== undefined ? { expiresAt: parent.expiresAt } : {}),
        parentSessionId: parent.id,
        shellKind: shellName,
        supportsSpawn: true,
        status: "live",
        createdAt: now,
        lastConnectedAt: now,
        isMock: true,
      };

      setTranscripts((prev) => ({
        ...prev,
        [parent.id]: [
          ...(prev[parent.id] ?? []),
          makeLine(
            `[proto -> host] spawn-shell { shell: "${options.shell}", cwd: "${options.cwd}" }`,
            "info",
          ),
          makeLine(
            `[proto <- host] spawn-shell-result ok=true session="${childSlug}" code="${childCode.slice(0, 6)}…"`,
            "success",
          ),
        ],
        [childSession.id]: [
          makeLine(
            `[tokimeki v1.2] Spawned from ${parent.sessionSlug} (cwd=${options.cwd}, shell=${shellName})`,
            "info",
          ),
          makeLine(`Session attached: ${childSlug} · Local-only storage`, "success"),
          makeLine("Type `help`, `ls`, `git status`, `ps`, or `clear`.", "muted"),
        ],
      }));

      setState((prev) => ({
        ...prev,
        sessions: [...prev.sessions, childSession],
        workspaces: prev.workspaces.map((ws) => {
          const isOwner = ws.id === parent.workspaceId;
          const isActive = ws.id === prev.activeWorkspaceId;
          if (!isOwner && !isActive) return ws;
          const expanded = isOwner ? { ...ws, collapsed: false } : ws;
          if (!isActive) return expanded;
          return mountChildInWorkspace(expanded, childSession.id, parent.id, options.target);
        }),
      }));
    },
    [sessionById, state.sessions],
  );

  const runTerminalCommand = useCallback(
    (sessionId: string, command: string) => {
      const session = sessionById.get(sessionId);
      if (!session || session.mode === "listener" || session.status !== "live") return;
      const result = evaluateMockCommand(command, session);
      setTranscripts((prev) => ({
        ...prev,
        [sessionId]: result.clear
          ? []
          : [...(prev[sessionId] ?? []), ...result.lines].slice(-200),
      }));
    },
    [sessionById],
  );

  const exportBackup = useCallback(() => exportWorkbenchBackup(state), [state]);

  const importBackup = useCallback((raw: string): boolean => {
    const parsed = parseWorkbenchBackup(raw);
    if (!parsed) return false;
    setState(parsed);
    return true;
  }, []);

  const clearAllLocal = useCallback(() => {
    clearAllRememberedPasscodes();
    const empty = clearWorkbenchState(identity.signedIn ? identity.namespace : null);
    setState(empty);
    setTranscripts({});
  }, [identity.namespace, identity.signedIn]);

  const loadDemoData = useCallback(() => {
    userPickedWorkspaceRef.current = false;
    const seeded = loadDemoWorkbenchState();
    let finalState = seeded;
    if (identity.signedIn && identity.namespace) {
      const ns = identity.namespace;
      finalState = {
        ...seeded,
        activeWorkspaceId: NAMESPACE_WORKSPACE_ID,
        workspaces: sortWorkspaces([createNamespaceWorkspace(ns, false), ...seeded.workspaces]),
        sessions: [...createNamespaceSeedSessions(ns), ...seeded.sessions],
      };
      saveWorkbenchState(finalState);
    }
    setState(finalState);
    const map: Record<string, TerminalLine[]> = {};
    for (const s of finalState.sessions) {
      map[s.id] = buildInitialTranscript(s);
    }
    setTranscripts(map);
  }, [identity.namespace, identity.signedIn]);

  return {
    state,
    visibleWorkspaces,
    defaultWorkspaceId,
    activeWorkspace,
    workspaceSessions,
    sessionsByWorkspace,
    sessionById,
    transcripts,
    updateSessionMeta,
    selectWorkspace,
    toggleWorkspaceCollapse,
    setAllWorkspacesCollapsed,
    createWorkspace,
    deleteWorkspace,
    setLayoutMode,
    setSplitRatio,
    setSplitRatioY,
    setCol3Ratios,
    setFocusedPane,
    assignSessionToPane,
    clearPane,
    attachSession,
    attachSpawnedChild,
    removeSessionToHistory,
    restoreHistorySession,
    clearHistory,
    toggleSessionConnection,
    unlockPasscodeSession,
    disconnectAllInWorkspace,
    spawnMockChildShell,
    runTerminalCommand,
    exportBackup,
    importBackup,
    clearAllLocal,
    loadDemoData,
  };
}
