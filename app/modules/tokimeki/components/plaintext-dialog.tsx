// One-time plaintext token dialog (moved from the old /tokimeki/tokens page).
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { copyToClipboard } from "@/lib/clipboard";
import type { CreateTokimekiTokenOutput } from "../types";

export interface PlaintextDialogProps {
  readonly result: CreateTokimekiTokenOutput | null;
  readonly onClose: () => void;
}

export function PlaintextDialog({ result, onClose }: PlaintextDialogProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    setCopied(false);
    setCopyError(null);
  }, [result]);

  const handleCopy = async () => {
    if (!result) return;
    const ok = await copyToClipboard(result.token);
    if (ok) {
      setCopied(true);
      setCopyError(null);
    } else {
      setCopyError("Copy failed — clipboard is unavailable. Select the token manually.");
    }
  };

  return (
    <Dialog
      open={result !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Master token created"
      description="Copy it now — it will not be shown again."
    >
      {result ? (
        <div className="space-y-4">
          <div className="rounded-md border bg-muted/50 p-3">
            <code className="block break-all font-mono text-xs leading-relaxed">
              {result.token}
            </code>
          </div>
          {copyError ? (
            <p role="alert" className="text-xs text-destructive">
              {copyError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => void handleCopy()}
              aria-label={copied ? "Copied" : "Copy token to clipboard"}
            >
              {copied ? <Check className="text-success" aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Store it where the host runs. To rotate, create a new token and replace the old value;
            the previous token remains valid until it expires.
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
