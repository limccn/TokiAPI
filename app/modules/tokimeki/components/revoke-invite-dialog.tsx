// Revoke confirmation shared by /meki overview and sessions page.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useRevokeTokimekiInvite } from "../hooks/use-tokimeki-invites";
import type { InviteSummaryOutput } from "../types";

export interface RevokeInviteDialogProps {
  /** Null closes the dialog. */
  readonly invite: InviteSummaryOutput | null;
  readonly onClose: () => void;
}

export function RevokeInviteDialog({ invite, onClose }: RevokeInviteDialogProps) {
  const revoke = useRevokeTokimekiInvite();
  const [error, setError] = useState<string | null>(null);

  if (invite === null) return null;

  const confirm = async () => {
    setError(null);
    try {
      await revoke.mutateAsync(invite.id);
      onClose();
    } catch (mutationError) {
      setError(
        mutationError instanceof Error ? mutationError.message : "Failed to revoke the link",
      );
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Revoke share link"
      description="New redemptions stop immediately."
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => void confirm()}
            disabled={revoke.isPending}
          >
            {revoke.isPending ? "Revoking…" : "Revoke"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
          {invite.session}
        </p>
        {error === null ? null : (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
