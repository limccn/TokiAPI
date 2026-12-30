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
      description="Copy it now — shown once."
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleCopy()}
            aria-label={copied ? "Copied" : "Copy token to clipboard"}
          >
            {copied ? <Check className="size-3.5 text-success" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button size="sm" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      {result ? (
        <div className="space-y-3">
          <div className="rounded-md border border-border bg-background p-3">
            <code className="block break-all font-mono text-xs leading-relaxed">
              {result.token}
            </code>
          </div>
          {copyError ? (
            <p role="alert" className="text-xs text-destructive">
              {copyError}
            </p>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
