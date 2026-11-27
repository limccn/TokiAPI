// Share-message template used by the hub and the /meki share surfaces.
// English only (2026-11-23 user decision). Optional lines are omitted when absent.

export interface ShareMessageInput {
  readonly url: string;
  readonly session: string;
  /** Session token (TOKIMEKI_SESSION_TOKEN), when the caller knows it. */
  readonly token?: string;
  /** Session passcode (TOKIMEKI_PASSCODE), when the caller generated it. */
  readonly passcode?: string;
}

export function buildShareMessage(input: ShareMessageInput): string {
  const lines = [
    "I created a shared session on Tokimeki.",
    `Join: ${input.url}`,
    `Session: ${input.session}`,
  ];
  if (input.token !== undefined && input.token.length > 0) {
    lines.push(`Token: ${input.token}`);
  }
  if (input.passcode !== undefined && input.passcode.length > 0) {
    lines.push(`Passcode: ${input.passcode}`);
  }
  return lines.join("\n");
}
