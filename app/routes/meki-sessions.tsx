// /meki/sessions — full session share-link management.
import { useState } from "react";
import { Plus } from "lucide-react";
import { useApiConfig } from "@/hooks/use-api-config";
import { PageContainer } from "@/components/layout/page-container";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { ConsoleTabs } from "@/modules/tokimeki/components/console-tabs";
import { NewSessionDialog } from "@/modules/tokimeki/components/new-session-dialog";
import { RevokeInviteDialog } from "@/modules/tokimeki/components/revoke-invite-dialog";
import { SessionCard } from "@/modules/tokimeki/components/session-card";
import { ShareSessionDialog } from "@/modules/tokimeki/components/share-session-dialog";
import {
  useTokimekiInvites,
  useTokimekiNamespace,
} from "@/modules/tokimeki/hooks/use-tokimeki-invites";
import type { InviteSummaryOutput } from "@/modules/tokimeki/types";

export default function MekiSessionsPage() {
  const config = useApiConfig();
  const enabled = config.data?.tokimekiEnabled === true;
  const relayUrl = config.data?.tokimekiRelayUrl ?? "";

  const invitesQuery = useTokimekiInvites(enabled);
  const namespaceQuery = useTokimekiNamespace(enabled);

  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<InviteSummaryOutput | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InviteSummaryOutput | null>(null);

  if (config.isLoading) {
    return (
      <PageContainer>
        <PageHeader title="Sessions" />
        <PageLoading />
      </PageContainer>
    );
  }

  if (!enabled) {
    return (
      <PageContainer>
        <PageHeader title="Sessions" />
        <EmptyState
          title="Tokimeki is not configured"
          description="Set TOKIMEKI_JWT_PRIVATE_JWK and TOKIMEKI_RELAY_URL to enable share links."
        />
      </PageContainer>
    );
  }

  const invites = invitesQuery.data?.items ?? [];
  const namespace = namespaceQuery.data?.namespace;

  return (
    <PageContainer>
      <PageHeader
        title="Sessions"
        description="Create one-time viewer or listener links. The link works once the host starts."
        actions={
          <Button
            onClick={() => setNewSessionOpen(true)}
            disabled={relayUrl.length === 0}
          >
            <Plus aria-hidden="true" />
            New session
          </Button>
        }
      />
      <ConsoleTabs />

      {relayUrl.length === 0 ? (
        <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          TOKIMEKI_RELAY_URL is not configured; commands cannot be generated.
        </p>
      ) : null}

      {invitesQuery.isLoading ? <PageLoading /> : null}
      {invitesQuery.isError ? (
        <ErrorState
          message={
            invitesQuery.error instanceof Error ? invitesQuery.error.message : undefined
          }
          onRetry={() => void invitesQuery.refetch()}
        />
      ) : null}
      {invitesQuery.data !== undefined && invites.length === 0 ? (
        <EmptyState
          title="No sessions yet"
          description="Create one to share a running session."
        />
      ) : null}

      {invites.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {invites.map((invite) => (
              <SessionCard
                key={invite.id}
                invite={invite}
                onShare={setShareTarget}
                onRevoke={setRevokeTarget}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Codes are stored as hashes. Use Share on a row to create another link; old URLs
            cannot be recovered.
          </p>
        </>
      ) : null}

      <NewSessionDialog
        open={newSessionOpen}
        onOpenChange={setNewSessionOpen}
        namespace={namespace}
        relayUrl={relayUrl}
        enabled={enabled}
      />
      {shareTarget === null ? null : (
        <ShareSessionDialog
          key={shareTarget.id}
          invite={shareTarget}
          relayUrl={relayUrl}
          onClose={() => setShareTarget(null)}
        />
      )}
      {revokeTarget === null ? null : (
        <RevokeInviteDialog
          key={revokeTarget.id}
          invite={revokeTarget}
          onClose={() => setRevokeTarget(null)}
        />
      )}
    </PageContainer>
  );
}
