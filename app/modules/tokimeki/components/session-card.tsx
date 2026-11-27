// Compact session/invite card for /meki lists: two lines, icon-only row actions.
import { Lock, Share2, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatCompactDateTime } from "../lib/compact-date";
import { cn } from "@/lib/utils";
import type { InviteSummaryOutput } from "../types";

function statusVariant(status: InviteSummaryOutput["status"]): "success" | "destructive" | "muted" {
  if (status === "active") return "success";
  if (status === "revoked") return "destructive";
  return "muted";
}

export interface SessionCardProps {
  readonly invite: InviteSummaryOutput;
  readonly onShare?: (invite: InviteSummaryOutput) => void;
  readonly onRevoke?: (invite: InviteSummaryOutput) => void;
  readonly revoking?: boolean;
}

export function SessionCard({ invite, onShare, onRevoke, revoking = false }: SessionCardProps) {
  const startsExpired = invite.status === "expired";
  return (
    <Card>
      <CardContent className="flex min-h-16 items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <code
              className="truncate font-mono text-sm font-semibold"
              title={invite.session}
            >
              {invite.session}
            </code>
            <Badge variant={statusVariant(invite.status)}>{invite.status}</Badge>
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span>{invite.mode === "listener" ? "Listener" : "Viewer"}</span>
            <span className="size-1 rounded-full bg-border" aria-hidden="true" />
            <span className="truncate">
              {startsExpired ? "expired" : "expires"} {formatCompactDateTime(invite.expiresAt)}
            </span>
            {invite.passcodeRequired ? (
              <span className="inline-flex shrink-0 items-center" title="Passcode required">
                <Lock className="size-3" aria-hidden="true" />
                <span className="sr-only">Passcode required</span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-7 sm:size-8"
            aria-label={`Share ${invite.session}`}
            title="Share"
            onClick={() => onShare?.(invite)}
          >
            <Share2 aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "size-7 sm:size-8",
              invite.status === "revoked" ? undefined : "text-destructive hover:text-destructive",
            )}
            aria-label={`Revoke ${invite.session}`}
            title={invite.status === "revoked" ? "Link already revoked" : "Revoke link"}
            disabled={invite.status === "revoked" || revoking}
            onClick={() => onRevoke?.(invite)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
