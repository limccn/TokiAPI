// Zero-leak session handoff between /#t-<code>, /tokimeki, and /tokimeki/workspace,
// plus human-readable invite expiry formatting.
// Security invariant: invite codes travel only via URL fragment (#import=<code>) or
// tab-scoped sessionStorage — never URL query strings or remote APIs.
import type { SessionRoleMode } from "./types";
import { extractInviteCode } from "./storage";

const HANDOFF_STORAGE_KEY = "tokimeki:workspace-handoff";

export interface WorkspaceHandoffPayload {
  readonly code: string;
  readonly session?: string;
  readonly mode?: SessionRoleMode;
  readonly passcodeRequired?: boolean;
  readonly expiresAt?: string;
}

export function buildWorkspaceImportUrl(code: string): string {
  return `/tokimeki#import=${encodeURIComponent(code)}`;
}

export function writeWorkspaceHandoff(payload: WorkspaceHandoffPayload): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Private mode or storage disabled: fragment #import=<code> still carries the code.
  }
}

export function consumeWorkspaceHandoff(
  expectedCode?: string | null,
): WorkspaceHandoffPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(HANDOFF_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.code !== "string") return null;
    const code = extractInviteCode(parsed.code);
    if (code === null) return null;
    if (expectedCode && code !== expectedCode) return null;
    const mode: SessionRoleMode | undefined =
      parsed.mode === "listener" ? "listener" : parsed.mode === "viewer" ? "viewer" : undefined;
    return {
      code,
      ...(typeof parsed.session === "string" ? { session: parsed.session } : {}),
      ...(mode !== undefined ? { mode } : {}),
      ...(typeof parsed.passcodeRequired === "boolean"
        ? { passcodeRequired: parsed.passcodeRequired }
        : {}),
      ...(typeof parsed.expiresAt === "string" ? { expiresAt: parsed.expiresAt } : {}),
    };
  } catch {
    return null;
  }
}

/** Extract invite code from #import=<code>, #t-<code>, or legacy ?import=<code>. */
export function extractImportCodeFromLocation(hash: string, search: string): string | null {
  if (hash.startsWith("#import=")) {
    const raw = decodeURIComponent(hash.slice("#import=".length));
    const code = extractInviteCode(raw);
    if (code !== null) return code;
  }
  if (hash.startsWith("#t-")) {
    const code = extractInviteCode(hash);
    if (code !== null) return code;
  }
  if (search.length > 0) {
    const params = new URLSearchParams(search);
    const raw = params.get("import");
    if (raw) {
      const code = extractInviteCode(raw);
      if (code !== null) return code;
    }
  }
  return null;
}

export interface ExpiryBadgeInfo {
  readonly label: string;
  readonly expired: boolean;
  readonly soon: boolean;
  readonly title: string;
}

export function formatExpiryBadge(
  expiresAt: string | undefined,
  nowMs = Date.now(),
): ExpiryBadgeInfo | null {
  if (!expiresAt) return null;
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return null;
  const exact = new Date(ts).toLocaleString();
  const diffMs = ts - nowMs;
  if (diffMs <= 0) {
    return { label: "Expired", expired: true, soon: false, title: `Expired at ${exact}` };
  }
  const minutes = Math.max(1, Math.ceil(diffMs / 60_000));
  if (minutes < 60) {
    return { label: `${minutes}m`, expired: false, soon: true, title: `Expires at ${exact}` };
  }
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 24) {
    return {
      label: `${hours}h`,
      expired: false,
      soon: hours < 2,
      title: `Expires at ${exact}`,
    };
  }
  const days = Math.floor(diffMs / 86_400_000);
  return { label: `${days}d`, expired: false, soon: false, title: `Expires at ${exact}` };
}
