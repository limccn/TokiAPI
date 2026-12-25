// Unified New Session modal for /tokimeki Workspace (absorbs /tokimeki/host and /tokimeki/attach).
// Two tabs:
//   - Attach: paste #t-<code> to connect directly into Workspace (real POST /api/tokimeki/attach),
//             plus collapsible CLI/manual attach command generator & QR share view for /tokimeki/attach#t-<code>.
//   - Host:   full host command generator (Platform / Shell / ACP / Passcode / Advanced / JSON / Credential / QR)
//             with 1-click "Wait in Workspace" to pre-mount the generated session into a split pane.
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ChevronDown,
  Columns2,
  ExternalLink,
  Plug,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Chip, CommandBlock } from "@/components/ui/command-block";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MiniSegment } from "@/components/ui/mini-segment";
import { QrCode } from "@/components/ui/qr-code";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useApiConfig } from "@/hooks/use-api-config";
import { useSession } from "@/hooks/use-session";
import { ApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { useAnonHost } from "../../hooks/use-anon-host";
import { useCreateTokimekiToken } from "../../hooks/use-create-tokimeki-token";
import {
  useCreateTokimekiInvite,
  useTokimekiNamespace,
} from "../../hooks/use-tokimeki-invites";
import { useWindowSizeOptions } from "../../hooks/use-window-size-options";
import {
  agentLabel,
  CopyRow,
  EditableField,
  INSTALL_COMMAND,
  OptionSection,
  readSkipCookie,
  triggerBlobDownload,
  writeSkipCookie,
  type AttachResult,
  type HostOptions,
  type HostResult,
} from "../../hub/primitives";
import {
  buildAttachCommand,
  isSafeCommandValue,
  type ShellKind,
} from "../../lib/attach-command";
import {
  ACP_COMMANDS,
  buildCredentialLine,
  buildHostCommand,
  buildHostConfigEnvelope,
  type AgentKind,
} from "../../lib/host-command";
import {
  isValidHostSessionName,
  parseAttachInput,
  resolveHostSessionName,
} from "../../lib/hub-input";
import {
  defaultShell,
  detectPlatform,
  PLATFORM_OPTIONS,
  SHELLS_BY_PLATFORM,
  type Platform,
} from "../../lib/platform";
import { normalizeSessionSlug } from "../../lib/session-input";
import {
  generatePasscode,
  generateSessionToken,
  generateWordSlug,
  isValidPasscode,
  isValidSessionToken,
} from "../../lib/session-token";
import { buildShareMessage } from "../../lib/share-message";
import { TTL_OPTIONS, type TtlPreset } from "../../lib/ttl-options";
import type { WindowSizePreset } from "../../lib/window-size";
import { withAttachLock } from "../../viewer/attach-mutex";
import type { AttachSessionDraft } from "../hooks/use-workbench-store";
import { extractInviteCode } from "../storage";
import { ANONYMOUS_WORKSPACE_ID, type SessionRoleMode } from "../types";

export type NewSessionTab = "attach" | "host";

export interface NewSessionDialogProps {
  readonly open: boolean;
  readonly initialTab: NewSessionTab;
  /** Optional code from `/tokimeki/attach#t-<code>` CLI share URL. */
  readonly sharedInviteCode?: string | null;
  readonly workspaceId: string;
  readonly workspaceName: string;
  readonly onClose: () => void;
  readonly onAttach: (draft: AttachSessionDraft) => void;
}

export function NewSessionDialog({
  open,
  initialTab,
  sharedInviteCode = null,
  workspaceId,
  workspaceName,
  onClose,
  onAttach,
}: NewSessionDialogProps) {
  const config = useApiConfig();
  const session = useSession();
  const signedIn = session.user !== null;
  const usePersonalHost = signedIn && workspaceId !== ANONYMOUS_WORKSPACE_ID;
  const namespaceQuery = useTokimekiNamespace(usePersonalHost && open);
  const createToken = useCreateTokimekiToken();
  const createInvite = useCreateTokimekiInvite();
  const anonHost = useAnonHost();

  const [tab, setTab] = useState<NewSessionTab>(initialTab);
  const [installOpen, setInstallOpen] = useState(false);
  const [skipInstall, setSkipInstall] = useState(false);

  // Quick Workspace Attach state
  const [linkInput, setLinkInput] = useState("");
  const [label, setLabel] = useState("");
  const [quickPending, setQuickPending] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  // CLI / Manual Attach state
  const [cliLinkInput, setCliLinkInput] = useState("");
  const [manualSession, setManualSession] = useState("");
  const [manualToken, setManualToken] = useState("");
  const [manualPasscode, setManualPasscode] = useState("");
  const [cliPending, setCliPending] = useState(false);
  const [cliError, setCliError] = useState<string | null>(null);
  const [attachResult, setAttachResult] = useState<AttachResult | null>(null);

  // Host generator state
  const [platform, setPlatform] = useState<Platform>("linux");
  const [shell, setShell] = useState<ShellKind>("bash");
  const [agent, setAgent] = useState<AgentKind>("claude");
  const [customCommand, setCustomCommand] = useState("");
  const [nameValue, setNameValue] = useState("");
  const [tokenValue, setTokenValue] = useState("");
  const [passcodeOn, setPasscodeOn] = useState(false);
  const [passcodeValue, setPasscodeValue] = useState("");
  const [windowSize, setWindowSize] = useState<WindowSizePreset>("auto");
  const windowSizeOptions = useWindowSizeOptions(windowSize, setWindowSize);
  const [allowWeb, setAllowWeb] = useState(true);
  const [allowSpawn, setAllowSpawn] = useState(false);
  const [listener, setListener] = useState(false);
  const [ttlPreset, setTtlPreset] = useState<TtlPreset>("24");
  const [hostError, setHostError] = useState<string | null>(null);
  const [hostPending, setHostPending] = useState(false);
  const [hostResult, setHostResult] = useState<HostResult | null>(null);
  const [configDownloadError, setConfigDownloadError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const shareCopiedTimerRef = useRef<number | null>(null);

  const enabled = config.data?.tokimekiEnabled !== false;
  const relayUrl = config.data?.tokimekiRelayUrl ?? "";
  const namespaceValue = namespaceQuery.data?.namespace;
  const sessionSlugValue =
    namespaceValue === undefined
      ? nameValue
      : normalizeSessionSlug(namespaceValue, nameValue);

  useEffect(() => {
    const detected = detectPlatform();
    const detectedShell = defaultShell(detected);
    setPlatform(detected);
    setShell(detectedShell);
    const skip = readSkipCookie();
    setSkipInstall(skip);
    setInstallOpen(!skip);
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    if (sharedInviteCode) {
      setLinkInput(sharedInviteCode);
    }
  }, [initialTab, open, sharedInviteCode]);

  useEffect(() => {
    return () => {
      if (shareCopiedTimerRef.current !== null) {
        window.clearTimeout(shareCopiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const sharedWebUrl =
    sharedInviteCode && typeof window !== "undefined"
      ? `${window.location.origin}/#t-${sharedInviteCode}`
      : null;

  const handleSessionNameChange = (raw: string) => {
    if (namespaceValue === undefined) {
      setNameValue(raw);
      return;
    }
    const slug = normalizeSessionSlug(namespaceValue, raw);
    setNameValue(slug.length === 0 ? "" : `${namespaceValue}.${slug}`);
  };

  const regenerateSessionName = async () => {
    const resolved =
      namespaceValue ?? (await namespaceQuery.refetch()).data?.namespace;
    if (resolved === undefined) {
      setHostError("Could not resolve your namespace");
      return;
    }
    setNameValue(`${resolved}.${generateWordSlug()}`);
  };

  const attachCodeToWorkspace = async (rawInput: string, customLabel?: string) => {
    const code = extractInviteCode(rawInput);
    if (code === null) {
      setQuickError("Enter a valid share link (…/#t-<code>) or 16-char invite code.");
      return;
    }
    setQuickError(null);
    setQuickPending(true);
    try {
      const result = await withAttachLock(async () => {
        const response = await fetch("/api/tokimeki/attach", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ code }),
        });
        if (response.status === 410) {
          return { ok: false as const, message: "This link is invalid or has expired." };
        }
        if (!response.ok) {
          return { ok: false as const, message: "Server is temporarily unavailable." };
        }
        const body = (await response.json()) as {
          session: string;
          mode: SessionRoleMode;
          passcodeRequired: boolean;
          expiresAt?: string;
        };
        return { ok: true as const, body };
      });

      if (!result.ok) {
        setQuickError(result.message);
        return;
      }

      onAttach({
        workspaceId,
        label: (customLabel ?? label).trim() || result.body.session,
        code,
        sessionSlug: result.body.session,
        mode: result.body.mode,
        passcodeRequired: result.body.passcodeRequired,
        ...(result.body.expiresAt !== undefined ? { expiresAt: result.body.expiresAt } : {}),
        isMock: false,
      });
      setLinkInput("");
      setLabel("");
      setQuickError(null);
      onClose();
    } catch {
      setQuickError("Network error while verifying share link.");
    } finally {
      setQuickPending(false);
    }
  };

  const handleQuickAttachSubmit = (event: FormEvent) => {
    event.preventDefault();
    void attachCodeToWorkspace(linkInput);
  };

  const generateCliAttach = async (event: FormEvent) => {
    event.preventDefault();
    setCliError(null);
    if (relayUrl.length === 0) {
      setCliError("TOKIMEKI_RELAY_URL is not configured for this deployment");
      return;
    }
    const linkRaw = cliLinkInput.trim();
    const sessionRaw = manualSession.trim();
    const passcode = manualPasscode.trim();
    const redeeming = linkRaw.length > 0;
    let code: string | null = null;
    if (redeeming) {
      const parsed = parseAttachInput(linkRaw);
      if (parsed === null || parsed.kind === "session") {
        setCliError("Enter a share link (https://…/#t-…) or a bare invite code");
        return;
      }
      code = parsed.code;
    } else {
      if (sessionRaw.length === 0) {
        setCliError("Paste a share link, or enter session name and token");
        return;
      }
      if (manualToken.trim().length === 0) {
        setCliError("Enter the session token for manual attach");
        return;
      }
    }
    if (passcode.length > 0 && !isSafeCommandValue(passcode)) {
      setCliError("Passcode contains shell-unsafe characters");
      return;
    }
    setCliPending(true);
    try {
      if (redeeming && code !== null) {
        const response = await fetch("/api/tokimeki/attach/cli", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ code }),
        });
        if (response.status === 410) {
          setCliError("This link is invalid or has expired");
          return;
        }
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(body?.error?.message ?? "Failed to redeem link");
        }
        const body = (await response.json()) as {
          token: string;
          session: string;
          mode: "viewer" | "listener";
          allowWeb: boolean;
          passcodeRequired: boolean;
          expiresAt: string;
        };
        if (body.passcodeRequired && passcode.length === 0) {
          setCliError("This link requires a passcode. Enter it below.");
          return;
        }
        setAttachResult({
          session: body.session,
          token: body.token,
          webUrl: linkRaw.startsWith("http") ? linkRaw : `${window.location.origin}/#t-${code}`,
          mode: body.mode,
          allowWeb: body.allowWeb,
          passcodeRequired: body.passcodeRequired,
          ...(passcode.length > 0 ? { passcode } : {}),
          expiresAt: body.expiresAt,
        });
      } else {
        const passcodeProvided = passcode.length > 0;
        setAttachResult({
          session: sessionRaw,
          token: manualToken.trim(),
          webUrl: null,
          mode: "viewer",
          allowWeb: true,
          passcodeRequired: passcodeProvided,
          ...(passcodeProvided ? { passcode } : {}),
          expiresAt: null,
        });
      }
    } catch (error) {
      setCliError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Failed",
      );
    } finally {
      setCliPending(false);
    }
  };

  const generateHost = async (event: FormEvent) => {
    event.preventDefault();
    setHostError(null);
    if (relayUrl.length === 0) {
      setHostError("TOKIMEKI_RELAY_URL is not configured for this deployment");
      return;
    }
    if (agent === "custom" && customCommand.trim().length === 0) {
      setHostError("Enter the custom TUI command");
      return;
    }
    const passcode = passcodeValue.trim();
    if (passcodeOn && !isValidPasscode(passcode)) {
      setHostError("Passcode must be exactly 6 digits");
      return;
    }
    const sessionNameOverride = nameValue.trim();
    const sessionTokenOverride = tokenValue.trim();
    if (sessionNameOverride.length > 0 && !isValidHostSessionName(sessionNameOverride)) {
      setHostError("Session name may use letters, digits, dot, dash and underscore (max 64)");
      return;
    }
    if (
      sessionTokenOverride.length > 0 &&
      usePersonalHost &&
      !isValidSessionToken(sessionTokenOverride)
    ) {
      setHostError("Session token must be 6-8 digits");
      return;
    }
    setHostPending(true);
    try {
      const sessionToken =
        usePersonalHost && sessionTokenOverride.length > 0
          ? sessionTokenOverride
          : generateSessionToken();
      const options: HostOptions = {
        ...(passcodeOn ? { passcode } : {}),
        ...(windowSize !== "auto" ? { windowSize } : {}),
        ...(allowSpawn
          ? { allowSpawn: true, tokiapiOrigin: window.location.origin }
          : {}),
      };
      let hostToken: string;
      let namespace: string;
      let sessionName: string;
      let inviteUrl: string;
      let expiresAt: string | null = null;
      if (usePersonalHost) {
        const nsResult =
          namespaceQuery.data ?? (await namespaceQuery.refetch()).data ?? undefined;
        if (nsResult === undefined) {
          throw new Error("Could not resolve your namespace");
        }
        namespace = nsResult.namespace;
        sessionName = resolveHostSessionName(
          sessionNameOverride,
          namespace,
          generateWordSlug(),
        );
        if (!isValidHostSessionName(sessionName)) {
          throw new Error(
            "Session name may use letters, digits, dot, dash and underscore (max 64)",
          );
        }
        const created = await createToken.mutateAsync({ name: `host-${sessionName}` });
        hostToken = created.token;
        const invite = await createInvite.mutateAsync({
          session: sessionName,
          mode: listener ? "listener" : "viewer",
          ttlSeconds: Number(ttlPreset) * 3600,
          allowWeb,
          passcodeRequired: passcodeOn,
        });
        inviteUrl = invite.invite.url;
        expiresAt = invite.invite.expiresAt;
      } else {
        const anonymous = await anonHost.mutateAsync({ passcodeRequired: passcodeOn });
        hostToken = anonymous.token;
        namespace = anonymous.namespace;
        sessionName = anonymous.session;
        inviteUrl = anonymous.inviteUrl;
        expiresAt = anonymous.expiresAt;
      }
      setHostResult({
        token: hostToken,
        namespace,
        session: sessionName,
        sessionToken,
        inviteUrl,
        expiresAt,
        anonymous: !usePersonalHost,
        allowWeb: usePersonalHost ? allowWeb : true,
        options,
      });
    } catch (error) {
      setHostError(error instanceof Error ? error.message : "Failed to generate command");
    } finally {
      setHostPending(false);
    }
  };

  const handleSkipInstallToggle = (next: boolean) => {
    setSkipInstall(next);
    writeSkipCookie(next);
    if (next) setInstallOpen(false);
  };

  const copyShareMessage = async () => {
    if (hostResult === null) return;
    const ok = await copyToClipboard(
      buildShareMessage({
        url: hostResult.inviteUrl,
        session: hostResult.session,
        token: hostResult.sessionToken,
        ...(hostResult.options.passcode === undefined
          ? {}
          : { passcode: hostResult.options.passcode }),
      }),
    );
    if (!ok) return;
    if (shareCopiedTimerRef.current !== null) {
      window.clearTimeout(shareCopiedTimerRef.current);
    }
    setShareCopied(true);
    shareCopiedTimerRef.current = window.setTimeout(() => {
      shareCopiedTimerRef.current = null;
      setShareCopied(false);
    }, 1500);
  };

  const downloadJsonConfig = () => {
    if (hostResult === null) return;
    setConfigDownloadError(null);
    try {
      const envelope = buildHostConfigEnvelope({
        relayUrl,
        token: hostResult.token,
        namespace: hostResult.namespace,
        session: hostResult.session,
        sessionToken: hostResult.sessionToken,
        ...hostResult.options,
      });
      triggerBlobDownload(
        JSON.stringify(JSON.parse(envelope), null, 2),
        "application/json",
        "tokimeki-config.json",
      );
    } catch (error) {
      setConfigDownloadError(error instanceof Error ? error.message : "Failed to export JSON");
    }
  };

  const downloadCredentialLine = () => {
    if (hostResult === null) return;
    setConfigDownloadError(null);
    try {
      const line = buildCredentialLine({
        relayUrl,
        token: hostResult.token,
        namespace: hostResult.namespace,
      });
      triggerBlobDownload(`${line}\n`, "text/plain", `${hostResult.namespace}.credential`);
    } catch (error) {
      setConfigDownloadError(
        error instanceof Error ? error.message : "Failed to build credential line",
      );
    }
  };

  let hostCommand: string | null = null;
  let hostCommandError: string | null = null;
  let credentialLine: string | null = null;
  if (hostResult !== null && relayUrl.length > 0) {
    try {
      hostCommand = buildHostCommand({
        shell,
        relayUrl,
        token: hostResult.token,
        namespace: hostResult.namespace,
        session: hostResult.session,
        sessionToken: hostResult.sessionToken,
        agent,
        customCommand,
        ...hostResult.options,
      });
    } catch (error) {
      hostCommandError = error instanceof Error ? error.message : "Could not render command";
    }
    try {
      credentialLine = buildCredentialLine({
        relayUrl,
        token: hostResult.token,
        namespace: hostResult.namespace,
      });
    } catch {
      credentialLine = null;
    }
  }

  let cliAttachCommand: string | null = null;
  if (attachResult !== null && relayUrl.length > 0) {
    try {
      cliAttachCommand = buildAttachCommand({
        shell,
        relayUrl,
        session: attachResult.session,
        token: attachResult.token,
        mode: attachResult.mode,
        ...(attachResult.passcode === undefined ? {} : { passcode: attachResult.passcode }),
      });
    } catch {
      cliAttachCommand = null;
    }
  }

  const hostInviteCode = hostResult ? extractInviteCode(hostResult.inviteUrl) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-session-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Attach/Host tabs */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 id="new-session-title" className="truncate text-sm font-semibold text-foreground">
              {workspaceName}
            </h2>
            <div
              role="tablist"
              aria-label="Session action"
              className="inline-flex items-center rounded-md border border-border bg-background/70 p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "attach"}
                onClick={() => setTab("attach")}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors",
                  tab === "attach"
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Plug className="size-3" aria-hidden="true" />
                <span>Attach</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "host"}
                onClick={() => setTab("host")}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors",
                  tab === "host"
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Terminal className="size-3" aria-hidden="true" />
                <span>Host</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {!enabled ? (
            <p className="text-sm text-muted-foreground">
              Tokimeki is not configured on this deployment.
            </p>
          ) : tab === "attach" ? (
            <div className="space-y-4">
              {/* Optional QR card when arrived via CLI's /tokimeki/attach#t-<code> */}
              {sharedWebUrl !== null && sharedInviteCode !== null && (
                <div className="flex flex-col items-center gap-2.5 rounded-lg border border-border bg-background/60 p-4">
                  <QrCode
                    value={sharedWebUrl}
                    size={152}
                    caption="Scan to open"
                    downloadName="tokimeki-share-qr.svg"
                  />
                  <div className="w-full">
                    <CommandBlock value={sharedWebUrl} />
                  </div>
                </div>
              )}

              {/* Primary Workspace Attach form */}
              <form onSubmit={handleQuickAttachSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wb-attach-link" className="text-xs">
                    Share link or invite code
                  </Label>
                  <Input
                    id="wb-attach-link"
                    value={linkInput}
                    onChange={(e) => {
                      setLinkInput(e.target.value);
                      if (quickError) setQuickError(null);
                    }}
                    placeholder="https://tokiapi.app/#t-k8m2x9p5q7w3r6t8"
                    className="font-mono text-xs"
                    autoFocus
                  />
                  {quickError !== null && (
                    <p className="text-xs text-destructive" role="alert">
                      {quickError}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wb-attach-label" className="text-xs">
                    Label (optional)
                  </Label>
                  <Input
                    id="wb-attach-label"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Defaults to session name"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
                    <span>Local storage only</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={onClose}>
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={quickPending}>
                      {quickPending ? "Connecting…" : "Attach"}
                    </Button>
                  </div>
                </div>
              </form>

              {/* Collapsible CLI / Manual Attach */}
              <OptionSection title="CLI / Manual attach">
                <form onSubmit={(e) => void generateCliAttach(e)} className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="cli-attach-link" className="text-xs">
                      Share link (redeem for CLI)
                    </Label>
                    <Input
                      id="cli-attach-link"
                      value={cliLinkInput}
                      onChange={(e) => setCliLinkInput(e.target.value)}
                      placeholder="https://…/#t-xxxxxxxx"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="cli-attach-session" className="text-xs">
                        Session
                      </Label>
                      <Input
                        id="cli-attach-session"
                        value={manualSession}
                        onChange={(e) => setManualSession(e.target.value)}
                        placeholder="c6a2.slug"
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cli-attach-token" className="text-xs">
                        Token
                      </Label>
                      <Input
                        id="cli-attach-token"
                        value={manualToken}
                        onChange={(e) => setManualToken(e.target.value)}
                        placeholder="482613"
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="cli-attach-passcode" className="text-xs">
                        Passcode
                      </Label>
                      <Input
                        id="cli-attach-passcode"
                        type="password"
                        value={manualPasscode}
                        onChange={(e) => setManualPasscode(e.target.value)}
                        placeholder="Optional"
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cli-attach-platform" className="text-xs">
                        Platform
                      </Label>
                      <Select
                        id="cli-attach-platform"
                        value={platform}
                        onChange={(e) => {
                          const next = e.target.value as Platform;
                          setPlatform(next);
                          setShell(defaultShell(next));
                        }}
                      >
                        {PLATFORM_OPTIONS.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cli-attach-shell" className="text-xs">
                        Shell
                      </Label>
                      <Select
                        id="cli-attach-shell"
                        value={shell}
                        onChange={(e) => setShell(e.target.value as ShellKind)}
                      >
                        {SHELLS_BY_PLATFORM[platform].map((kind) => (
                          <option key={kind} value={kind}>
                            {kind}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  {cliError !== null && (
                    <p role="alert" className="text-xs text-destructive">
                      {cliError}
                    </p>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={cliPending || relayUrl.length === 0}
                  >
                    {cliPending ? "Generating…" : "Generate CLI command"}
                  </Button>
                </form>

                {attachResult !== null && cliAttachCommand !== null && (
                  <div className="space-y-2 pt-2">
                    <CommandBlock value={cliAttachCommand} />
                    {attachResult.allowWeb && attachResult.webUrl !== null && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (attachResult.webUrl) {
                            window.open(attachResult.webUrl, "_blank", "noopener");
                          }
                        }}
                      >
                        <ExternalLink className="mr-1.5 size-3.5" />
                        Open standalone tab
                      </Button>
                    )}
                  </div>
                )}
              </OptionSection>
            </div>
          ) : hostResult === null ? (
            <div className="space-y-4">
              {/* Collapsible Install CLI helper */}
              <div className="rounded-lg border border-border bg-background/60">
                <button
                  type="button"
                  onClick={() => setInstallOpen((v) => !v)}
                  aria-expanded={installOpen}
                  className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-foreground"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ChevronDown
                      className={cn(
                        "size-3.5 text-muted-foreground transition-transform",
                        installOpen && "rotate-180",
                      )}
                    />
                    <span>Install CLI (Node.js ≥ 22.12)</span>
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    @limccn/tokimeki
                  </span>
                </button>
                {installOpen && (
                  <div className="space-y-2.5 border-t border-border px-3 py-2.5">
                    <CommandBlock value={INSTALL_COMMAND} />
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                      <Switch
                        checked={skipInstall}
                        onCheckedChange={handleSkipInstallToggle}
                        aria-label="Hide install step next time"
                      />
                      <span>Hide next time</span>
                    </label>
                  </div>
                )}
              </div>

              <form onSubmit={(e) => void generateHost(e)} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="hub-platform" className="text-xs">
                      Platform
                    </Label>
                    <Select
                      id="hub-platform"
                      value={platform}
                      onChange={(e) => {
                        const next = e.target.value as Platform;
                        setPlatform(next);
                        setShell(defaultShell(next));
                      }}
                    >
                      {PLATFORM_OPTIONS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="hub-shell" className="text-xs">
                      Shell
                    </Label>
                    <Select
                      id="hub-shell"
                      value={shell}
                      onChange={(e) => setShell(e.target.value as ShellKind)}
                    >
                      {SHELLS_BY_PLATFORM[platform].map((kind) => (
                        <option key={kind} value={kind}>
                          {kind}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="hub-acp" className="text-xs">
                    Command
                  </Label>
                  <Select
                    id="hub-acp"
                    value={agent}
                    onChange={(e) => setAgent(e.target.value as AgentKind)}
                  >
                    {ACP_COMMANDS.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </Select>
                </div>

                {agent === "custom" && (
                  <div className="space-y-1">
                    <Label htmlFor="hub-custom" className="text-xs">
                      Custom command
                    </Label>
                    <Input
                      id="hub-custom"
                      value={customCommand}
                      onChange={(e) => setCustomCommand(e.target.value)}
                      placeholder="vim"
                    />
                  </div>
                )}

                {usePersonalHost && (
                  <OptionSection title="Session">
                    <EditableField
                      id="hub-session-name"
                      label="Session name"
                      value={sessionSlugValue}
                      placeholder="Auto-generated"
                      prefix={namespaceValue}
                      onChange={handleSessionNameChange}
                      onRegenerate={() => void regenerateSessionName()}
                    />
                    <EditableField
                      id="hub-session-token"
                      label="Session token"
                      value={tokenValue}
                      placeholder="Auto-generated"
                      inputMode="numeric"
                      onChange={setTokenValue}
                      onRegenerate={() => setTokenValue(generateSessionToken())}
                    />
                  </OptionSection>
                )}

                <OptionSection
                  title="Passcode"
                  trailing={
                    <span onClick={(e) => e.preventDefault()}>
                      <Switch
                        checked={passcodeOn}
                        onCheckedChange={(next) => {
                          setPasscodeOn(next);
                          if (next && passcodeValue.trim().length === 0) {
                            setPasscodeValue(generatePasscode());
                          }
                        }}
                        aria-label="Enable passcode"
                      />
                    </span>
                  }
                >
                  {passcodeOn ? (
                    <EditableField
                      id="hub-passcode"
                      label="Passcode (6 digits)"
                      value={passcodeValue}
                      inputMode="numeric"
                      onChange={setPasscodeValue}
                      onRegenerate={() => setPasscodeValue(generatePasscode())}
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">Off</p>
                  )}
                </OptionSection>

                <OptionSection title="Advanced">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium">Window size</span>
                    <MiniSegment
                      value={windowSize}
                      onChange={setWindowSize}
                      ariaLabel="Window size"
                      options={windowSizeOptions}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium">Remote shell spawn</span>
                    <Switch
                      checked={allowSpawn}
                      onCheckedChange={setAllowSpawn}
                      aria-label="Enable remote shell spawn"
                    />
                  </div>
                  {usePersonalHost && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium">Browser access</span>
                        <Switch
                          checked={allowWeb}
                          onCheckedChange={setAllowWeb}
                          aria-label="Browser access"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium">Mode</span>
                        <MiniSegment
                          value={listener ? "listener" : "viewer"}
                          onChange={(next) => setListener(next === "listener")}
                          ariaLabel="Share mode"
                          options={[
                            { id: "viewer", label: "Viewer" },
                            { id: "listener", label: "Listener" },
                          ]}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium">TTL</span>
                        <MiniSegment
                          value={ttlPreset}
                          onChange={setTtlPreset}
                          ariaLabel="Share link TTL"
                          options={TTL_OPTIONS}
                        />
                      </div>
                    </>
                  )}
                </OptionSection>

                {!signedIn ? (
                  <div className="flex items-center justify-between rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                    <span>Sign in for custom TTL &amp; namespace</span>
                    <Link
                      className="font-medium text-foreground underline underline-offset-2"
                      to="/login"
                      state={{ from: "/tokimeki" }}
                    >
                      Sign in
                    </Link>
                  </div>
                ) : !usePersonalHost ? (
                  <div className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                    Anonymous workspace — generates an ephemeral anonymous host.
                  </div>
                ) : null}

                {hostError !== null && (
                  <p role="alert" className="text-xs text-destructive">
                    {hostError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button type="button" variant="outline" size="sm" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={hostPending || relayUrl.length === 0}>
                    {hostPending ? "Generating…" : "Generate"}
                  </Button>
                </div>
              </form>
            </div>
          ) : (
            /* Host Generated Result View */
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <Chip>{shell}</Chip>
                <Chip>{agentLabel(agent)}</Chip>
                {!hostResult.anonymous && <Chip>{listener ? "Listener" : "Viewer"}</Chip>}
              </div>

              {hostCommandError === null && hostCommand !== null ? (
                <>
                  <CommandBlock value={hostCommand} />
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <button
                      type="button"
                      className="underline underline-offset-2 hover:text-foreground"
                      onClick={downloadJsonConfig}
                    >
                      Download JSON
                    </button>
                    {credentialLine !== null && (
                      <button
                        type="button"
                        className="underline underline-offset-2 hover:text-foreground"
                        onClick={downloadCredentialLine}
                      >
                        Download credential
                      </button>
                    )}
                  </div>
                  {configDownloadError !== null && (
                    <p role="alert" className="text-xs text-destructive">
                      {configDownloadError}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-destructive">
                  {hostCommandError ?? "Could not render command."}
                </p>
              )}

              {hostResult.allowWeb && (
                <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed border-border bg-background/50 p-3">
                  <QrCode value={hostResult.inviteUrl} size={140} caption="Scan to open" />
                </div>
              )}
              <CommandBlock value={hostResult.inviteUrl} />

              <OptionSection title="Session details">
                <CopyRow label="Session" value={hostResult.session} />
                <CopyRow label="Token" value={hostResult.sessionToken} />
                {hostResult.options.passcode !== undefined && (
                  <CopyRow label="Passcode" value={hostResult.options.passcode} />
                )}
                <button
                  type="button"
                  className="inline-block py-1 text-xs text-foreground underline underline-offset-2"
                  onClick={() => void copyShareMessage()}
                >
                  Copy share message
                </button>
                {shareCopied && (
                  <span className="ml-2 text-xs text-muted-foreground" role="status">
                    Copied
                  </span>
                )}
              </OptionSection>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setHostResult(null)}
                >
                  Back
                </Button>
                <div className="flex items-center gap-2">
                  {hostResult.allowWeb && hostInviteCode !== null && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        onAttach({
                          workspaceId,
                          label: hostResult.session,
                          code: hostInviteCode,
                          sessionSlug: hostResult.session,
                          mode: listener ? "listener" : "viewer",
                          passcodeRequired: hostResult.options.passcode !== undefined,
                          ...(hostResult.expiresAt !== null
                            ? { expiresAt: hostResult.expiresAt }
                            : {}),
                          isMock: false,
                        });
                        setHostResult(null);
                        onClose();
                      }}
                    >
                      <Columns2 className="mr-1.5 size-3.5" aria-hidden="true" />
                      Wait in Workspace
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setHostResult(null);
                      onClose();
                    }}
                  >
                    Done
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
