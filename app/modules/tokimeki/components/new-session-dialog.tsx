// New session dialog: Full session (host token + invite + command) or invite-only.
import { useState, type FormEvent } from "react";
import { Info, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip, CommandBlock } from "@/components/ui/command-block";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MiniSegment } from "@/components/ui/mini-segment";
import { QrCode } from "@/components/ui/qr-code";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatDateTime } from "@/lib/format";
import { useCreateTokimekiToken } from "../hooks/use-create-tokimeki-token";
import { useWindowSizeOptions } from "../hooks/use-window-size-options";
import { useCreateTokimekiInvite } from "../hooks/use-tokimeki-invites";
import { type ShellKind } from "../lib/attach-command";
import { ACP_COMMANDS, buildHostCommand, type AgentKind } from "../lib/host-command";
import {
  PLATFORM_OPTIONS,
  SHELLS_BY_PLATFORM,
  defaultShell,
  detectPlatform,
  type Platform,
} from "../lib/platform";
import { composeSessionId, normalizeSessionSlug } from "../lib/session-input";
import {
  generatePasscode,
  generateSessionToken,
  generateWordSlug,
  isValidPasscode,
} from "../lib/session-token";
import { buildShareMessage } from "../lib/share-message";
import { TTL_OPTIONS, ttlSeconds, type TtlPreset } from "../lib/ttl-options";
import type { WindowSizePreset } from "../lib/window-size";
import type { InviteMode } from "../types";
import { CopyButton } from "./copy-button";

type CreationMode = "full" | "invite";
type ResultTab = "link" | "command";

const VISIBLE_ACP_COMMANDS = ACP_COMMANDS.filter((entry) => entry.id !== "custom");

export interface NewSessionDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly namespace: string | undefined;
  readonly relayUrl: string;
  readonly enabled: boolean;
  /** Called after a new invite exists, so list pages can reveal it (filter/page reset). */
  readonly onCreated?: () => void;
}

export function NewSessionDialog({
  open,
  onOpenChange,
  namespace,
  relayUrl,
  enabled,
  onCreated,
}: NewSessionDialogProps) {
  const createInvite = useCreateTokimekiInvite();
  const createToken = useCreateTokimekiToken();

  const [creationMode, setCreationMode] = useState<CreationMode>("full");
  const [slug, setSlug] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [passcodeOn, setPasscodeOn] = useState(false);
  const [passcodeValue, setPasscodeValue] = useState("");
  const [windowSize, setWindowSize] = useState<WindowSizePreset>("auto");
  const windowSizeOptions = useWindowSizeOptions(windowSize, setWindowSize);
  const [allowWeb, setAllowWeb] = useState(true);
  const [inviteMode, setInviteMode] = useState<InviteMode>("viewer");
  const [ttl, setTtl] = useState<TtlPreset>("24");

  const [platform, setPlatform] = useState<Platform>("linux");
  const [shell, setShell] = useState<ShellKind>("bash");
  const [agent, setAgent] = useState<AgentKind>("claude");

  const [created, setCreated] = useState<{ url: string; session: string; expiresAt: string } | null>(
    null,
  );
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [hostTokenExpiresAt, setHostTokenExpiresAt] = useState<string | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultTab, setResultTab] = useState<ResultTab>("link");

  // Reset on open without an effect (render-time pattern used by the existing dialogs).
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setCreationMode("full");
      setSlug(generateWordSlug());
      setSessionToken(generateSessionToken());
      setPasscodeOn(false);
      setPasscodeValue("");
      setWindowSize("auto");
      setAllowWeb(true);
      setInviteMode("viewer");
      setTtl("24");
      const detected = detectPlatform();
      setPlatform(detected);
      setShell(defaultShell(detected));
      setAgent("claude");
      setCreated(null);
      setHostToken(null);
      setHostTokenExpiresAt(null);
      setCommandError(null);
      setSubmitError(null);
      setSubmitting(false);
      setResultTab("link");
    }
  }

  const inviteOnly = creationMode === "invite";
  const showPasscodeValue = !inviteOnly && passcodeOn;
  const canSubmit = enabled && relayUrl.length > 0 && namespace !== undefined && !submitting;

  const resetResult = () => {
    setCreated(null);
    setHostToken(null);
    setHostTokenExpiresAt(null);
    setCommandError(null);
    setSubmitError(null);
    setResultTab("link");
    setSlug(generateWordSlug());
    setSessionToken(generateSessionToken());
  };

  const requestHostToken = async (session: string) => {
    setCommandError(null);
    try {
      const result = await createToken.mutateAsync({ name: `host-${session}` });
      setHostToken(result.token);
      setHostTokenExpiresAt(result.record.expiresAt);
    } catch (error) {
      setCommandError(
        error instanceof Error ? error.message : "Failed to create the host token",
      );
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    if (!enabled) {
      setSubmitError("Tokimeki is not configured on this deployment.");
      return;
    }
    if (relayUrl.length === 0) {
      setSubmitError("TOKIMEKI_RELAY_URL is not configured; the session cannot be created.");
      return;
    }
    if (namespace === undefined) {
      setSubmitError("Could not resolve your namespace");
      return;
    }
    let session: string;
    try {
      session = composeSessionId(namespace, slug, generateWordSlug());
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Invalid session name");
      return;
    }
    if (!inviteOnly && passcodeOn && !isValidPasscode(passcodeValue)) {
      setSubmitError("Passcode must be exactly 6 digits");
      return;
    }

    setSubmitting(true);
    try {
      const inviteResult = await createInvite.mutateAsync({
        session,
        mode: inviteMode,
        ttlSeconds: ttlSeconds(ttl),
        allowWeb,
        passcodeRequired: passcodeOn,
      });
      setCreated({
        url: inviteResult.invite.url,
        session: inviteResult.invite.session,
        expiresAt: inviteResult.invite.expiresAt,
      });
      setResultTab("link");
      // The new invite is active and newest-first; reveal it even if the list
      // behind the dialog is on a later page or a non-active filter.
      onCreated?.();
      if (inviteOnly) {
        setHostToken(null);
        setHostTokenExpiresAt(null);
        return;
      }
      await requestHostToken(session);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Failed to create the session");
    } finally {
      setSubmitting(false);
    }
  };

  const shareText =
    created === null
      ? ""
      : buildShareMessage({
          url: created.url,
          session: created.session,
          ...(inviteOnly ? {} : { token: sessionToken }),
          ...(inviteOnly || !passcodeOn ? {} : { passcode: passcodeValue }),
        });

  let hostCommand: string | null = null;
  let hostCommandError: string | null = commandError;
  if (created !== null && hostToken !== null && !inviteOnly) {
    try {
      hostCommand = buildHostCommand({
        shell,
        relayUrl,
        token: hostToken,
        namespace: namespace ?? "",
        session: created.session,
        sessionToken,
        agent,
        ...(passcodeOn ? { passcode: passcodeValue } : {}),
        ...(windowSize === "auto" ? {} : { windowSize }),
      });
    } catch (error) {
      hostCommandError =
        error instanceof Error ? error.message : "Could not render the host command";
    }
  }

  const title = inviteOnly ? "New share link" : "New session";

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title}>
      <div className="space-y-4">
        {created === null ? (
          <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3" noValidate>
            <MiniSegment
              value={creationMode}
              onChange={setCreationMode}
              ariaLabel="Session creation mode"
              block
              options={[
                { id: "full", label: "Full session" },
                { id: "invite", label: "Share link only" },
              ]}
            />

            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2.5">
              <Label htmlFor="new-session-slug" className="flex items-center gap-1 text-xs">
                Session
                <span
                  title={
                    inviteOnly
                      ? "Paste the session id from your host command; the namespace prefix is fixed."
                      : "Namespace is fixed to your account. Only the slug is editable."
                  }
                >
                  <Info className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </span>
              </Label>
              <div className="flex h-9 min-w-0 items-stretch overflow-hidden rounded-md border border-input bg-transparent">
                <span className="flex shrink-0 items-center border-r bg-muted/40 px-2 font-mono text-xs text-muted-foreground">
                  {namespace ?? "…"}.
                </span>
                <input
                  id="new-session-slug"
                  className="min-w-0 flex-1 bg-transparent px-2 font-mono text-xs outline-none placeholder:text-muted-foreground disabled:opacity-50"
                  value={slug}
                  maxLength={64}
                  disabled={namespace === undefined}
                  onChange={(event) =>
                    setSlug(normalizeSessionSlug(namespace ?? "", event.target.value))
                  }
                  aria-label="Session slug"
                  placeholder="steady-otter"
                />
                <button
                  type="button"
                  className="flex w-9 shrink-0 items-center justify-center border-l text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                  aria-label="Regenerate session name"
                  title="Regenerate"
                  disabled={namespace === undefined}
                  onClick={() => setSlug(generateWordSlug())}
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <hr className="border-border" />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="flex items-center gap-1 text-xs">
                Passcode
                <span
                  title={
                    inviteOnly
                      ? "Require a passcode for this link. The host sets the actual value."
                      : "6 digits. Attaching the share link will require it."
                  }
                >
                  <Info className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </span>
              </Label>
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
            </div>
            {showPasscodeValue ? (
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2.5">
                <span aria-hidden="true" />
                <div className="flex items-center gap-2">
                  <Input
                    value={passcodeValue}
                    inputMode="numeric"
                    maxLength={6}
                    onChange={(event) => setPasscodeValue(event.target.value)}
                    className="font-mono text-xs"
                    aria-label="Passcode"
                    placeholder="123456"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Regenerate passcode"
                    title="Regenerate"
                    onClick={() => setPasscodeValue(generatePasscode())}
                  >
                    <RefreshCw aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : null}

            <hr className="border-border" />

            {inviteOnly ? null : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs">Window size</Label>
                <MiniSegment
                  value={windowSize}
                  onChange={setWindowSize}
                  ariaLabel="Window size"
                  options={windowSizeOptions}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs">Browser access</Label>
              <Switch
                checked={allowWeb}
                onCheckedChange={setAllowWeb}
                aria-label="Browser access"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs">Mode</Label>
              <MiniSegment
                value={inviteMode}
                onChange={setInviteMode}
                ariaLabel="Access mode"
                options={[
                  { id: "viewer", label: "Viewer" },
                  { id: "listener", label: "Listener" },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs">TTL</Label>
              <MiniSegment value={ttl} onChange={setTtl} ariaLabel="Link TTL" options={TTL_OPTIONS} />
            </div>

            {submitError === null ? null : (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {submitError}
              </p>
            )}
            {relayUrl.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                TOKIMEKI_RELAY_URL is not configured; commands cannot be generated.
              </p>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!canSubmit}>
                {submitting
                  ? "Creating…"
                  : inviteOnly
                    ? "Create share link"
                    : "Create session"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {inviteOnly ? null : (
              <MiniSegment
                value={resultTab}
                onChange={setResultTab}
                ariaLabel="Session result"
                block
                options={[
                  { id: "link", label: "Share link" },
                  { id: "command", label: "Host command" },
                ]}
              />
            )}

            {inviteOnly || resultTab === "link" ? (
              <div className="space-y-3">
                {allowWeb ? (
                  <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed bg-muted/30 p-3">
                    <QrCode value={created.url} size={148} caption="Scan to join" />
                  </div>
                ) : (
                  <p className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    Browser access is off — this link is for CLI attach only.
                  </p>
                )}
                <CommandBlock value={created.url} />
                <div className="flex flex-wrap gap-1.5">
                  <Chip>{inviteMode === "listener" ? "Listener" : "Viewer"}</Chip>
                  <Chip>{allowWeb ? "Web on" : "Web off"}</Chip>
                  {passcodeOn ? <Chip>Passcode required</Chip> : null}
                  <Chip>expires {formatDateTime(created.expiresAt)}</Chip>
                </div>
                <div className="flex flex-wrap gap-2">
                  <CopyButton value={created.url} label="Copy link" />
                  <CopyButton value={shareText} label="Copy share text" variant="default" />
                </div>
                <p className="text-xs text-muted-foreground">
                  {inviteOnly
                    ? "Invite-only: no host token or host command. The host must already be running with this session id. This link is shown only once."
                    : "This link is shown only once. Save it before closing."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="new-session-platform" className="text-xs">Platform</Label>
                    <Select
                      id="new-session-platform"
                      value={platform}
                      onChange={(event) => {
                        const next = event.target.value as Platform;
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
                    <Label htmlFor="new-session-shell" className="text-xs">Shell</Label>
                    <Select
                      id="new-session-shell"
                      value={shell}
                      onChange={(event) => setShell(event.target.value as ShellKind)}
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
                  <Label htmlFor="new-session-acp" className="text-xs">ACP command</Label>
                  <Select
                    id="new-session-acp"
                    value={agent}
                    onChange={(event) => setAgent(event.target.value as AgentKind)}
                  >
                    {VISIBLE_ACP_COMMANDS.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </Select>
                </div>
                {hostTokenExpiresAt === null ? null : (
                  <p className="text-xs text-muted-foreground">
                    host token expires {formatDateTime(hostTokenExpiresAt)}
                  </p>
                )}
                {hostToken === null && hostCommandError === null ? (
                  <p className="text-sm text-muted-foreground">Creating host token…</p>
                ) : hostCommandError === null && hostCommand !== null ? (
                  <>
                    <CommandBlock value={hostCommand} />
                    <CopyButton value={hostCommand} label="Copy host command" />
                  </>
                ) : (
                  <div className="space-y-2">
                    <p role="alert" className="text-sm text-destructive">
                      {hostCommandError ?? "Could not render the host command."}
                    </p>
                    {hostToken === null ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={createToken.isPending}
                        onClick={() => void requestHostToken(created.session)}
                      >
                        {createToken.isPending ? "Retrying…" : "Retry host command"}
                      </Button>
                    ) : null}                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Creates a host token named <code>host-{created.session}</code>. Keep the command
                  out of logs.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="ghost" onClick={resetResult}>
                Create another
              </Button>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
