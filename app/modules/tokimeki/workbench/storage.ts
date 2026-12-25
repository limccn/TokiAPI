// Local browser persistence (localStorage, schema v4).
// Privacy invariant: all workspaces, session attach metadata, and history live strictly
// inside browser localStorage — zero remote persistence, zero telemetry.
// Passcodes are NEVER stored in localStorage (tab-only sessionStorage via passcode-store).
import {
  createAnonymousWorkspace,
  createCleanInitialState,
  createInitialMockState,
  createNamespaceWorkspace,
} from "./mock-data";
import {
  ANONYMOUS_WORKSPACE_ID,
  ANONYMOUS_WORKSPACE_NAME,
  NAMESPACE_WORKSPACE_ID,
  type LocalSessionItem,
  type SessionHistoryItem,
  type WorkbenchPersistedState,
  type WorkbenchWorkspace,
} from "./types";

export const WORKBENCH_STORAGE_KEY = "tokimeki.workbench.v4";

const INVITE_CODE_PATTERN = /[2356789abcdefghjkmnpqrstuvwxyz]{16}/u;

/** Extract a 16-char invite code from a share URL (…/#t-<code>), #t-<code>, or bare code. */
export function extractInviteCode(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const hashMatch = trimmed.match(/#t-([2356789abcdefghjkmnpqrstuvwxyz]{16})/u);
  if (hashMatch?.[1]) return hashMatch[1];
  const bareMatch = trimmed.match(INVITE_CODE_PATTERN);
  if (bareMatch?.[0] && trimmed.length <= 24) return bareMatch[0];
  return null;
}

/** Generate a 16-char pseudo-random code (used only by optional Demo mode). */
export function generateMockInviteCode(): string {
  const alphabet = "2356789abcdefghjkmnpqrstuvwxyz";
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = "";
  for (const byte of bytes) {
    out += alphabet[byte % alphabet.length];
  }
  return out;
}

export function generateLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function isValidPersistedState(value: unknown): value is WorkbenchPersistedState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (obj["version"] !== 4) return false;
  if (typeof obj["activeWorkspaceId"] !== "string") return false;
  if (!Array.isArray(obj["workspaces"]) || obj["workspaces"].length === 0) return false;
  if (!Array.isArray(obj["sessions"]) || !Array.isArray(obj["history"])) return false;
  return true;
}

export function sortWorkspaces(workspaces: readonly WorkbenchWorkspace[]): WorkbenchWorkspace[] {
  const ns: WorkbenchWorkspace[] = [];
  const anon: WorkbenchWorkspace[] = [];
  const custom: WorkbenchWorkspace[] = [];
  for (const ws of workspaces) {
    if (ws.kind === "namespace" || ws.id === NAMESPACE_WORKSPACE_ID) ns.push(ws);
    else if (ws.kind === "anonymous" || ws.id === ANONYMOUS_WORKSPACE_ID) anon.push(ws);
    else custom.push(ws);
  }
  return [...ns, ...anon, ...custom];
}

export function normalizeSystemWorkspaces(state: WorkbenchPersistedState): WorkbenchPersistedState {
  const hasAnon = state.workspaces.some(
    (w) => w.id === ANONYMOUS_WORKSPACE_ID || w.kind === "anonymous",
  );
  const workspaces = hasAnon
    ? state.workspaces.map((w) =>
        w.id === ANONYMOUS_WORKSPACE_ID || w.kind === "anonymous"
          ? {
              ...w,
              id: ANONYMOUS_WORKSPACE_ID,
              name: ANONYMOUS_WORKSPACE_NAME,
              kind: "anonymous" as const,
            }
          : w,
      )
    : [createAnonymousWorkspace(true), ...state.workspaces];

  const ordered = sortWorkspaces(workspaces);
  const activeExists = ordered.some((w) => w.id === state.activeWorkspaceId);
  return {
    ...state,
    activeWorkspaceId: activeExists
      ? state.activeWorkspaceId
      : (ordered[0]?.id ?? ANONYMOUS_WORKSPACE_ID),
    workspaces: ordered,
  };
}

export function loadWorkbenchState(): WorkbenchPersistedState {
  if (typeof window === "undefined") {
    return createCleanInitialState();
  }
  try {
    const raw = window.localStorage.getItem(WORKBENCH_STORAGE_KEY);
    if (!raw) {
      const initial = createCleanInitialState();
      saveWorkbenchState(initial);
      return initial;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isValidPersistedState(parsed)) {
      const initial = createCleanInitialState();
      saveWorkbenchState(initial);
      return initial;
    }
    return normalizeSystemWorkspaces(parsed);
  } catch {
    return createCleanInitialState();
  }
}

export function saveWorkbenchState(state: WorkbenchPersistedState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WORKBENCH_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode or quota exceeded: stay in-memory without blocking UI.
  }
}

export function clearWorkbenchState(namespace: string | null): WorkbenchPersistedState {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(WORKBENCH_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  const anonWs = createAnonymousWorkspace(true);
  const workspaces: WorkbenchWorkspace[] =
    namespace !== null ? [createNamespaceWorkspace(namespace, true), anonWs] : [anonWs];
  const next: WorkbenchPersistedState = {
    version: 4,
    activeWorkspaceId: namespace !== null ? NAMESPACE_WORKSPACE_ID : ANONYMOUS_WORKSPACE_ID,
    workspaces,
    sessions: [],
    history: [],
  };
  saveWorkbenchState(next);
  return next;
}

export function loadDemoWorkbenchState(): WorkbenchPersistedState {
  const seeded = createInitialMockState();
  saveWorkbenchState(seeded);
  return seeded;
}

/** Export local backup JSON (zero passcodes, zero server secrets). */
export function exportWorkbenchBackup(state: WorkbenchPersistedState): string {
  const sanitized: WorkbenchPersistedState = {
    version: 4,
    activeWorkspaceId: state.activeWorkspaceId,
    workspaces: state.workspaces,
    sessions: state.sessions.map((s): LocalSessionItem => ({ ...s })),
    history: state.history.map((h): SessionHistoryItem => ({ ...h })),
  };
  return JSON.stringify(sanitized, null, 2);
}

export function parseWorkbenchBackup(raw: string): WorkbenchPersistedState | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValidPersistedState(parsed)) return null;
    return normalizeSystemWorkspaces(parsed);
  } catch {
    return null;
  }
}
