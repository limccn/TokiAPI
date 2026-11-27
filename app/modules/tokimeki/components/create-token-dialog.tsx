// Create master token dialog (moved from the old /tokimeki/tokens page).
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateTokimekiToken } from "../hooks/use-create-tokimeki-token";
import type { CreateTokimekiTokenOutput } from "../types";

export interface CreateTokenDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreated: (result: CreateTokimekiTokenOutput) => void;
}

export function CreateTokenDialog({ open, onOpenChange, onCreated }: CreateTokenDialogProps) {
  const createToken = useCreateTokimekiToken();
  const [name, setName] = useState("Master token");
  const [error, setError] = useState<string | null>(null);

  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setName("Master token");
      setError(null);
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError("Name is required");
      return;
    }
    if (trimmed.length > 100) {
      setError("Max 100 characters");
      return;
    }
    setError(null);
    try {
      const result = await createToken.mutateAsync({ name: trimmed });
      onOpenChange(false);
      onCreated(result);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to create token");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create master token"
      description="A long-lived Host JWT for the tokimeki relay. The secret is shown only once."
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        {error === null ? null : (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="tokimeki-token-name" className="text-xs">Name</Label>
          <Input
            id="tokimeki-token-name"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
            placeholder="laptop-claude"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Default lifetime is 30 days. There is no revocation list — a leaked token stays valid
          until it expires or the signing key is rotated.
        </p>
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={createToken.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={createToken.isPending}>
            {createToken.isPending ? "Creating…" : "Create token"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
