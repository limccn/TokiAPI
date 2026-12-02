// Compact token card for /meki lists: name + status / jti + expiry.
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatCompactDateTime } from "../lib/compact-date";
import { tokenStatus } from "../lib/token-status";
import type { TokimekiTokenRecord } from "../types";

export function TokenCard({ record }: { readonly record: TokimekiTokenRecord }) {
  const status = tokenStatus(record);
  return (
    <Card>
      <CardContent className="flex min-h-16 items-center px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {/* Mono matches the session id on SessionCard (12-02 console pass). */}
            <span className="truncate font-mono text-sm font-semibold" title={record.name}>
              {record.name}
            </span>
            <Badge variant={status === "expired" ? "muted" : "success"}>{status}</Badge>
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-mono">jti {record.jti.slice(0, 8)}…</span>
            <span className="size-1 rounded-full bg-border" aria-hidden="true" />
            <span className="truncate">
              {status === "expired" ? "expired" : "expires"}{" "}
              {formatCompactDateTime(record.expiresAt)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
