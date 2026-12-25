// /tokimeki 向导共享原语与工具（Phase 3C 从 tokimeki-home.tsx 拆出）。
import { useState } from "react";
import { Check, ChevronDown, Copy, Pencil, RotateCcw } from "lucide-react";
import { ACP_COMMANDS, type AgentKind } from "@/modules/tokimeki/lib/host-command";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const INSTALL_COMMAND = "npm install -g @limccn/tokimeki@latest";
const SKIP_COOKIE = "tokimeki_skip_install";

export function triggerBlobDownload(content: string, mimeType: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function agentLabel(agent: AgentKind): string {
  return ACP_COMMANDS.find((entry) => entry.id === agent)?.label ?? agent;
}

export function readSkipCookie(): boolean {
  return document.cookie
    .split(";")
    .some((entry) => entry.trim() === `${SKIP_COOKIE}=1`);
}

export function writeSkipCookie(enabled: boolean): void {
  // ON keeps the flag for a year; OFF lets it lapse immediately.
  document.cookie =
    enabled === true
      ? `${SKIP_COOKIE}=1; max-age=31536000; path=/; SameSite=Lax`
      : `${SKIP_COOKIE}=; max-age=0; path=/; SameSite=Lax`;
}

export interface HostOptions {
  readonly passcode?: string;
  readonly windowSize?: string;
  readonly allowSpawn?: boolean;
  readonly tokiapiOrigin?: string;
}

export interface HostResult {
  readonly token: string;
  readonly namespace: string;
  readonly session: string;
  readonly sessionToken: string;
  readonly inviteUrl: string;
  readonly expiresAt: string | null;
  readonly anonymous: boolean;
  readonly allowWeb: boolean;
  readonly options: HostOptions;
}

export interface AttachResult {
  readonly session: string;
  readonly token: string;
  /** Absolute share URL for the browser-open shortcut; null on direct attach. */
  readonly webUrl: string | null;
  readonly mode: "viewer" | "listener";
  readonly allowWeb: boolean;
  readonly passcodeRequired: boolean;
  readonly passcode?: string;
  readonly expiresAt: string | null;
}

export function CopyButton({ value, iconOnly = false }: { value: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={iconOnly ? "Copy" : undefined}
      className={cn(iconOnly && "shrink-0")}
      onClick={async () => {
        setCopied(await copyToClipboard(value));
        window.setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <Check /> : <Copy />}
      {iconOnly ? null : copied ? "Copied" : "Copy"}
    </Button>
  );
}

/** Session-details quote row: fixed label / wrapping value / fixed Copy. */
export function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-md border border-border/80 bg-background/60 px-3 py-1.5">
      <span className="w-16 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <code className="min-w-0 flex-1 break-all font-mono text-xs [overflow-wrap:anywhere]">
        {value}
      </code>
      <CopyButton value={value} iconOnly />
    </div>
  );
}

/** Input disabled by default with fixed-width regenerate + edit-toggle buttons.
 *  `prefix` renders a fixed namespace segment inside the same control. */
export function EditableField({
  id,
  label,
  value,
  placeholder,
  inputMode,
  prefix,
  onChange,
  onRegenerate,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  inputMode?: "numeric";
  prefix?: string;
  onChange: (value: string) => void;
  onRegenerate: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const input = (
    <Input
      id={id}
      value={value}
      placeholder={placeholder}
      inputMode={inputMode}
      readOnly={!editing}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        "min-w-0 flex-1 font-mono text-xs",
        !editing && "bg-muted/50 text-muted-foreground",
        prefix !== undefined &&
          "h-full rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0",
      )}
    />
  );
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        {prefix === undefined ? (
          input
        ) : (
          <div
            className={cn(
              "flex h-9 min-w-0 flex-1 items-stretch overflow-hidden rounded-md border border-input focus-within:ring-2 focus-within:ring-ring",
              !editing && "bg-muted/50",
            )}
          >
            <span className="flex items-center border-r bg-muted/40 px-2 font-mono text-xs text-muted-foreground">
              {prefix}.
            </span>
            {input}
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Regenerate ${label}`}
          title="Regenerate"
          onClick={onRegenerate}
        >
          <RotateCcw />
        </Button>
        <Button
          type="button"
          variant={editing ? "default" : "outline"}
          size="icon"
          aria-label={`${editing ? "Finish editing" : "Edit"} ${label}`}
          title={editing ? "Finish editing" : "Edit"}
          onClick={() => setEditing(!editing)}
        >
          {editing ? <Check /> : <Pencil />}
        </Button>
      </div>
    </div>
  );
}

/** Single-column collapsible option row; trailing slot sits on the summary line.
 *  标题前的 ▼/▲ 三角指示展开状态（group-open 旋转，无需受控 state）。 */
export function OptionSection({
  title,
  children,
  trailing,
}: {
  title: string;
  children: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <details className="group rounded-lg border border-border/80 bg-background/50">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
        {title}
        <span className="flex-1" />
        {trailing}
      </summary>
      <div className="space-y-3 border-t border-border/80 px-3 py-3">{children}</div>
    </details>
  );
}
