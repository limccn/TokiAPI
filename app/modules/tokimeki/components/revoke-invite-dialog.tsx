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
      title="Revoke this link?"
      description="New redemptions stop immediately. Session JWTs already issued stay valid until they expire."
    >
      <div className="space-y-4">
        <p className="font-mono text-xs text-muted-foreground">{invite.session}</p>
        {error === null ? null : (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => void confirm()}
            disabled={revoke.isPending}
          >
            {revoke.isPending ? "Revoking…" : "Revoke link"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
