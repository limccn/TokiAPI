// Row-level Share dialog: opens by creating a fresh invite-only link, or shows the CLI command.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip, CommandBlock } from "@/components/ui/command-block";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QrCode } from "@/components/ui/qr-code";
import { Select } from "@/components/ui/select";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  useCreateTokimekiInvite,
  useTokimekiInviteToken,
} from "../hooks/use-tokimeki-invites";
import {
  buildAttachCommand,
  type ShellKind,
} from "../lib/attach-command";
import {
  PLATFORM_OPTIONS,
  SHELLS_BY_PLATFORM,
  defaultShell,
  detectPlatform,
  type Platform,
} from "../lib/platform";
import { buildShareMessage } from "../lib/share-message";
import type {
  CreatedInvite,
  InviteSummaryOutput,
  InviteTokenResult,
} from "../types";
import { CopyButton } from "./copy-button";

const DEFAULT_LINK_TTL_SECONDS = 24 * 60 * 60;

export interface ShareSessionDialogProps {
  readonly invite: InviteSummaryOutput;
  readonly relayUrl: string;
  /** Called after a share link exists, so list pages can reveal it. */
  readonly onCreated?: () => void;
  readonly onClose: () => void;
}

type ShareTab = "link" | "command";

export function ShareSessionDialog({
  invite,
  relayUrl,
  onCreated,
  onClose,
}: ShareSessionDialogProps) {
  const createInvite = useCreateTokimekiInvite();
  const inviteToken = useTokimekiInviteToken();

  const [tab, setTab] = useState<ShareTab>("link");
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [commandResult, setCommandResult] = useState<InviteTokenResult | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [passcode, setPasscode] = useState("");
  const [platform, setPlatform] = useState<Platform>("linux");
  const [shell, setShell] = useState<ShellKind>("bash");
  const autoStarted = useRef(false);

  // The parent keys this dialog by invite id, so mount-time defaults are a fresh form.
  useEffect(() => {
    const detected = detectPlatform();
    setPlatform(detected);
    setShell(defaultShell(detected));
  }, []);

  const createLink = useCallback(async () => {
    setLinkError(null);
    try {
      const result = await createInvite.mutateAsync({
        session: invite.session,
        mode: invite.mode,
        ttlSeconds: DEFAULT_LINK_TTL_SECONDS,
        allowWeb: invite.allowWeb,
        passcodeRequired: invite.passcodeRequired,
      });
      setCreated(result.invite);
      // The new invite is active and newest-first; let the list reveal it even
      // when the current filter or page would hide it.
      onCreated?.();
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "Failed to create link");
    }
  }, [createInvite, invite, onCreated]);

  // One click on Share creates the link immediately (default TTL); the dialog shows it.
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    void createLink();
  }, [createLink]);

  const requestCommand = async () => {
    if (invite.status !== "active") return;
    setCommandError(null);
    try {
      const result = await inviteToken.mutateAsync(invite.id);
      setCommandResult(result);
    } catch (error) {
      setCommandError(
        error instanceof Error ? error.message : "Failed to issue a session token",
      );
    }
  };

  const selectTab = (next: ShareTab) => {
    if (next === "command" && invite.status !== "active") return;
    setTab(next);
    if (next === "command" && commandResult === null && commandError === null) {
      void requestCommand();
    }
  };

  let command: string | null = null;
  let commandErrorText: string | null = commandError;
  if (commandResult !== null) {
    if (relayUrl.length === 0) {
      commandErrorText = "TOKIMEKI_RELAY_URL is not configured; the command cannot be generated.";
    } else if (commandResult.passcodeRequired && passcode.trim().length === 0) {
      commandErrorText =
        "This session requires a passcode. Enter TOKIMEKI_PASSCODE to generate the command.";
    } else {
      try {
        command = buildAttachCommand({
          shell,
          relayUrl,
          session: commandResult.session,
          token: commandResult.token,
          mode: commandResult.mode,
          ...(passcode.trim().length === 0 ? {} : { passcode: passcode.trim() }),
        });
      } catch (error) {
        commandErrorText = error instanceof Error ? error.message : "Invalid command input";
      }
    }
  }

  const shareText =
    created === null
      ? ""
      : buildShareMessage({ url: created.url, session: created.session });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Share session"
      description={`${invite.session} (${invite.mode === "listener" ? "Listener" : "Viewer"}, ${
        invite.allowWeb ? "Web on" : "Web off"
      })`}
    >
      <div className="space-y-4">
        <div role="group" aria-label="Share method" className="flex w-full gap-0.5 rounded-md border border-border bg-background p-0.5">
          {(["link", "command"] as const).map((id) => {
            const label = id === "link" ? "Share link" : "Command";
            const commandDisabled = id === "command" && invite.status !== "active";
            return (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                disabled={commandDisabled}
                onClick={() => selectTab(id)}
                className={cn(
                  "flex-1 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                  tab === id
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        {tab === "link" ? (
          <div className="space-y-3">
            {linkError !== null ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-destructive">
                  {linkError}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void createLink()}
                  disabled={createInvite.isPending}
                >
                  {createInvite.isPending ? "Retrying…" : "Try again"}
                </Button>
              </div>
            ) : created === null ? (
              <p className="text-sm text-muted-foreground">Creating share link…</p>
            ) : (
              <>
                {invite.allowWeb ? (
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
                  <Chip>{created.mode === "listener" ? "Listener" : "Viewer"}</Chip>
                  <Chip>{created.allowWeb ? "Web on" : "Web off"}</Chip>
                  {created.passcodeRequired ? <Chip>Passcode required</Chip> : null}
                  <Chip>expires {formatDateTime(created.expiresAt)}</Chip>
                </div>
                <div className="flex flex-wrap gap-2">
                  <CopyButton value={created.url} label="Copy link" />
                  <CopyButton
                    value={shareText}
                    label="Copy share text"
                    variant="default"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Invite-only: no host token or host command. This link is shown only once;
                  existing links cannot be recovered.
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {invite.status !== "active" ? (
              <p className="text-sm text-muted-foreground">
                This link is no longer active. Create a fresh link from the Share link tab.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="share-command-platform" className="text-xs">Platform</Label>
                    <Select
                      id="share-command-platform"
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
                    <Label htmlFor="share-command-shell" className="text-xs">Shell</Label>
                    <Select
                      id="share-command-shell"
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
                {commandResult?.passcodeRequired ? (
                  <div className="space-y-2">
                    <Label htmlFor="share-command-passcode" className="text-xs">
                      Session passcode — this session requires one
                    </Label>
                    <Input
                      id="share-command-passcode"
                      type="password"
                      value={passcode}
                      onChange={(event) => setPasscode(event.target.value)}
                      placeholder="TOKIMEKI_PASSCODE"
                    />
                  </div>
                ) : null}
                {inviteToken.isPending ? (
                  <p className="text-sm text-muted-foreground">Issuing command…</p>
                ) : commandErrorText === null && command !== null ? (
                  <>
                    <CommandBlock value={command} />
                    <CopyButton value={command} label="Copy command" />
                  </>
                ) : (
                  <div className="space-y-2">
                    <p role="alert" className="text-sm text-destructive">
                      {commandErrorText ?? "Could not render the command."}
                    </p>
                    {commandError === null ? null : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void requestCommand()}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Revoking the link only blocks new redemptions; this JWT stays valid until{" "}
                  {commandResult === null ? "it expires" : formatDateTime(commandResult.expiresAt)}.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
