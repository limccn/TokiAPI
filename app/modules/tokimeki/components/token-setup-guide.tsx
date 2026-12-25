// /meki/tokens lower section: how to feed the issued Host JWT to the tokimeki CLI.
// Layout follows /keys Quick start: one card, a segmented mode switch, copyable blocks.
import { useState } from "react";
import { Link } from "react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CommandBlock } from "@/components/ui/command-block";
import { MiniSegment } from "@/components/ui/mini-segment";

type SetupMode = "env" | "config" | "credential";

const MODE_OPTIONS: ReadonlyArray<{ id: SetupMode; label: string }> = [
  { id: "env", label: "Environment variables" },
  { id: "config", label: "Config file" },
  { id: "credential", label: "Credential line" },
];

export interface TokenSetupGuideProps {
  readonly namespace: string | undefined;
  readonly relayUrl: string;
}

/** POSIX single-quote escape so a stray apostrophe cannot break the copyable block. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function TokenSetupGuide({ namespace, relayUrl }: TokenSetupGuideProps) {
  const [mode, setMode] = useState<SetupMode>("env");

  // The plaintext token is never recoverable, so the guide always uses a placeholder.
  // Namespace and relay URL are account configuration and can be shown for real.
  const relayValue = relayUrl.length > 0 ? relayUrl : "<relay-url>";
  const namespaceValue = namespace ?? "<namespace>";

  const envBlock = [
    `export TOKIMEKI_RELAY_URL=${shellQuote(relayValue)}`,
    `export TOKIMEKI_TOKEN=${shellQuote("<host-jwt>")}`,
    `export TOKIMEKI_NAMESPACE=${shellQuote(namespaceValue)}`,
  ].join("\n");

  const configBlock = JSON.stringify(
    {
      TOKIMEKI_RELAY_URL: relayValue,
      TOKIMEKI_TOKEN: "<host-jwt>",
      TOKIMEKI_NAMESPACE: namespaceValue,
    },
    null,
    2,
  );

  // The plaintext token is unavailable on this page, so show the format only.
  const credentialBlock = [namespaceValue, "<host-jwt>", relayValue].join("\t");

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Use a token</CardTitle>
        <CardDescription>
          Configure the tokimeki CLI with the Host JWT you copied when creating the token.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MiniSegment<SetupMode>
          value={mode}
          onChange={setMode}
          ariaLabel="Token configuration mode"
          options={MODE_OPTIONS}
        />

        {mode === "env" ? (
          <div className="space-y-2">
            <CommandBlock key={envBlock} value={envBlock} />
            <p className="text-xs text-muted-foreground">
              These lines use bash / zsh syntax; on fish, PowerShell or cmd, use the config file
              instead. The hub at{" "}
              <Link className="underline underline-offset-2" to="/tokimeki">
                /tokimeki
              </Link>{" "}
              generates the full start command, including the per-session name and token. Explicit
              environment variables win over the config file. Pasting the token into a shell may
              record it in your shell history; clear that entry afterwards.
            </p>
          </div>
        ) : mode === "config" ? (
          <div className="space-y-2">
            <CommandBlock key={configBlock} value={configBlock} />
            <p className="text-xs text-muted-foreground">
              Save the object as <code className="font-mono">~/.tokimeki/config.json</code>. Tokimeki 0.1.12+
              keeps host identity in <code className="font-mono">~/.tokimeki/credentials</code> and{" "}
              may remove legacy host keys from this file on migration. On macOS and Linux run{" "}
              <code className="font-mono">chmod 600 ~/.tokimeki/config.json</code> when it contains
              credentials. Keys must start with <code className="font-mono">TOKIMEKI_</code>;
              unknown keys are ignored. Tokimeki 0.1.12+ also supports{" "}
              <code className="font-mono">tokimeki login</code> and{" "}
              <code className="font-mono">tokimeki relay</code> for stored credentials. Precedence
              is explicit environment variables &gt; <code className="font-mono">--config</code>/{" "}
              <code className="font-mono">TOKIMEKI_CONFIG_FILE</code> &gt;{" "}
              <code className="font-mono">TOKIMEKI_CONFIG</code> &gt; stored credentials &gt; this file.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <CommandBlock key={credentialBlock} value={credentialBlock} />
            <p className="text-xs text-muted-foreground">
              Tokimeki 0.1.12+ stores host identity as one tab-separated line in{" "}
              <code className="font-mono">~/.tokimeki/credentials</code> (0600) and non-secret
              metadata in <code className="font-mono">~/.tokimeki/relay.json</code>. Save the line
              as a 0600 file and run{" "}
              <code className="font-mono">tokimeki relay import --provider tokiAPI &lt;file&gt;</code>;
              import merges by relay + namespace and does not wipe unrelated lines. Without{" "}
              <code className="font-mono">--provider tokiAPI</code>, the line has no TokiAPI share
              metadata. The plaintext token is not recoverable on this page, so only the format is
              shown.
            </p>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Replace <code className="font-mono">&lt;host-jwt&gt;</code> with the token from the create
          dialog, and <code className="font-mono">&lt;namespace&gt;</code> /{" "}
          <code className="font-mono">&lt;relay-url&gt;</code> when shown. The plaintext token is
          shown only once, right after creation. Tokens cannot be revoked: they stay valid until
          they expire or the signing key is rotated.
        </p>
      </CardContent>
    </Card>
  );
}
