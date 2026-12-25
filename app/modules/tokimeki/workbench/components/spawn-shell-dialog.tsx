// 通过 Tokimeki 协议（spawn-shell v1.2 RFC）从已接入的宿主机派生新的 Shell Session。
import { useState, type FormEvent } from "react";
import { GitFork, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type {
  LocalSessionItem,
  SpawnCwdMode,
  SpawnShellKind,
  SpawnShellOptions,
} from "../types";

interface SpawnShellDialogProps {
  readonly parentSession: LocalSessionItem | null;
  readonly onClose: () => void;
  readonly onSpawn: (parentId: string, options: SpawnShellOptions) => void;
}

const SHELL_LABELS: Readonly<Record<SpawnShellKind, string>> = {
  default: "Default ($SHELL)",
  zsh: "zsh",
  bash: "bash",
  sh: "sh",
  fish: "fish",
  pwsh: "pwsh",
  powershell: "powershell",
  cmd: "cmd",
};

const FALLBACK_SHELLS: readonly SpawnShellKind[] = ["default", "zsh", "bash", "pwsh"];

function isSpawnShellKind(value: string): value is SpawnShellKind {
  return value in SHELL_LABELS;
}

export function SpawnShellDialog({
  parentSession,
  onClose,
  onSpawn,
}: SpawnShellDialogProps) {
  const [shell, setShell] = useState<SpawnShellKind>("default");
  const [cwd, setCwd] = useState<SpawnCwdMode>("inherit");
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState<SpawnShellOptions["target"]>("auto-split");

  if (parentSession === null) return null;

  const advertised = parentSession.allowedSpawnShells?.filter(isSpawnShellKind);
  const shellOptions =
    advertised !== undefined && advertised.length > 0 ? advertised : FALLBACK_SHELLS;
  const effectiveShell: SpawnShellKind = shellOptions.includes(shell)
    ? shell
    : (shellOptions[0] ?? "default");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSpawn(parentSession.id, {
      shell: effectiveShell,
      cwd,
      label: label.trim(),
      target,
    });
    setLabel("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spawn-shell-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <GitFork className="size-4 text-primary" aria-hidden="true" />
            <h2 id="spawn-shell-title" className="text-sm font-semibold text-foreground">
              Spawn new shell session
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close spawn shell dialog"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/70 px-3 py-2 text-xs">
            <span className="truncate font-medium text-foreground">{parentSession.label}</span>
            <span className="shrink-0 font-mono text-[11px] text-primary">
              {parentSession.sessionSlug}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="spawn-shell-kind">Shell</Label>
              <Select
                id="spawn-shell-kind"
                value={effectiveShell}
                onChange={(e) => setShell(e.target.value as SpawnShellKind)}
              >
                {shellOptions.map((item) => (
                  <option key={item} value={item}>
                    {SHELL_LABELS[item]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="spawn-cwd">Directory</Label>
              <Select
                id="spawn-cwd"
                value={cwd}
                onChange={(e) => setCwd(e.target.value as SpawnCwdMode)}
              >
                <option value="inherit">Inherit parent</option>
                <option value="home">Home ($HOME)</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="spawn-label">Label</Label>
              <Input
                id="spawn-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. zsh · build-watch"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="spawn-target">Pane</Label>
              <Select
                id="spawn-target"
                value={target}
                onChange={(e) => setTarget(e.target.value as SpawnShellOptions["target"])}
              >
                <option value="auto-split">Auto split</option>
                <option value="p2">Pane 2</option>
                <option value="p1">Pane 1</option>
                <option value="sidebar-only">Sidebar only</option>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldAlert className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>Allowlisted shell via tokimeki v1.2 spawn-shell.</span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Spawn &amp; attach
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
