// Compact token card for /meki lists: name + status / jti + expiry.
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatCompactDateTime } from "../lib/compact-date";
import type { TokimekiTokenRecord } from "../types";

export function isTokenExpired(record: TokimekiTokenRecord, now = Date.now()): boolean {
  return new Date(record.expiresAt).getTime() <= now;
}

export function TokenCard({ record }: { readonly record: TokimekiTokenRecord }) {
  const expired = isTokenExpired(record);
  return (
    <Card>
      <CardContent className="flex min-h-16 items-center px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold" title={record.name}>
              {record.name}
            </span>
            <Badge variant={expired ? "muted" : "success"}>{expired ? "expired" : "active"}</Badge>
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-mono">jti {record.jti.slice(0, 8)}…</span>
            <span className="size-1 rounded-full bg-border" aria-hidden="true" />
            <span className="truncate">
              {expired ? "expired" : "expires"} {formatCompactDateTime(record.expiresAt)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
