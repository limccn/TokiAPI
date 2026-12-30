// /meki — Tokimeki console overview: namespace stats + capped sessions/tokens.
import { useState } from "react";
import { KeyRound, Plus } from "lucide-react";
import { Link } from "react-router";
import { useApiConfig } from "@/hooks/use-api-config";
import { PageContainer } from "@/components/layout/page-container";
import { WorkbenchHeader } from "@/components/layout/workbench-header";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { ConsoleTabs } from "@/modules/tokimeki/components/console-tabs";
import { CreateTokenDialog } from "@/modules/tokimeki/components/create-token-dialog";
import { MekiFooter } from "@/modules/tokimeki/components/meki-footer";
import { NamespaceStats } from "@/modules/tokimeki/components/namespace-stats";
import { NewSessionDialog } from "@/modules/tokimeki/components/new-session-dialog";
import { PlaintextDialog } from "@/modules/tokimeki/components/plaintext-dialog";
import { RevokeInviteDialog } from "@/modules/tokimeki/components/revoke-invite-dialog";
import { SessionCard } from "@/modules/tokimeki/components/session-card";
import { ShareSessionDialog } from "@/modules/tokimeki/components/share-session-dialog";
import { TokenCard } from "@/modules/tokimeki/components/token-card";
import {
  useTokimekiInvites,
  useTokimekiNamespace,
} from "@/modules/tokimeki/hooks/use-tokimeki-invites";
import { useTokimekiTokens } from "@/modules/tokimeki/hooks/use-tokimeki-tokens";
import { countInvites, countTokens } from "@/modules/tokimeki/lib/overview-stats";
import type {
  CreateTokimekiTokenOutput,
  InviteSummaryOutput,
} from "@/modules/tokimeki/types";

const SECTION_LIMIT = 4;

export default function MekiOverviewPage() {
  const config = useApiConfig();
  const enabled = config.data?.tokimekiEnabled === true;
  const relayUrl = config.data?.tokimekiRelayUrl ?? "";

  const namespaceQuery = useTokimekiNamespace(enabled);
  const invitesQuery = useTokimekiInvites(enabled);
  const tokensQuery = useTokimekiTokens(enabled);

  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [createTokenOpen, setCreateTokenOpen] = useState(false);
  const [createdToken, setCreatedToken] = useState<CreateTokimekiTokenOutput | null>(null);
  const [shareTarget, setShareTarget] = useState<InviteSummaryOutput | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InviteSummaryOutput | null>(null);

  if (config.isLoading) {
    return (
      <div className="flex min-h-screen flex-col">
        <WorkbenchHeader title="Tokimeki" />
        <PageContainer>
          <PageLoading />
        </PageContainer>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="flex min-h-screen flex-col">
        <WorkbenchHeader title="Tokimeki" />
        <PageContainer>
          <EmptyState
            title="Tokimeki is not configured"
            description="Set TOKIMEKI_JWT_PRIVATE_JWK and TOKIMEKI_RELAY_URL to enable the console."
          />
        </PageContainer>
      </div>
    );
  }

  const invites = invitesQuery.data?.items ?? [];
  const tokens = tokensQuery.data?.items ?? [];
  const namespace = namespaceQuery.data?.namespace;
  const loading = invitesQuery.isLoading || tokensQuery.isLoading;
  const error = invitesQuery.isError || tokensQuery.isError;

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Tokimeki"
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNewSessionOpen(true)}
              disabled={relayUrl.length === 0}
            >
              <Plus aria-hidden="true" />
              New session
            </Button>
            <Button size="sm" onClick={() => setCreateTokenOpen(true)}>
              <KeyRound aria-hidden="true" />
              Create token
            </Button>
          </>
        }
      />
      <ConsoleTabs />
      <PageContainer>

      {relayUrl.length === 0 ? (
        <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          TOKIMEKI_RELAY_URL is not configured; commands cannot be generated.
        </p>
      ) : null}

      {loading ? (
        <PageLoading />
      ) : error ? (
        <ErrorState
          message={
            invitesQuery.error instanceof Error
              ? invitesQuery.error.message
              : tokensQuery.error instanceof Error
                ? tokensQuery.error.message
                : undefined
          }
          onRetry={() => {
            void invitesQuery.refetch();
            void tokensQuery.refetch();
          }}
        />
      ) : (
        <>
          <NamespaceStats
            namespace={namespace}
            sessions={countInvites(invites)}
            tokens={countTokens(tokens)}
          />

          <section className="mt-6">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">Sessions</h2>
              <Link
                className="text-xs underline underline-offset-2"
                to="/meki/sessions"
              >
                View all →
              </Link>
            </div>
            {invites.length === 0 ? (
              <EmptyState
                title="No sessions yet"
                description="Create one to share a running session."
              />
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {invites.slice(0, SECTION_LIMIT).map((invite) => (
                    <SessionCard
                      key={invite.id}
                      invite={invite}
                      onShare={setShareTarget}
                      onRevoke={setRevokeTarget}
                    />
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {invites.length > SECTION_LIMIT
                    ? `Showing ${SECTION_LIMIT} of ${invites.length}`
                    : `${invites.length} total`}
                </p>
              </>
            )}
          </section>

          <section className="mt-6">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">Tokens</h2>
              <Link className="text-xs underline underline-offset-2" to="/meki/tokens">
                View all →
              </Link>
            </div>
            {tokens.length === 0 ? (
              <EmptyState
                title="No tokens yet"
                description="Create a token to host a tokimeki session."
              />
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {tokens.slice(0, SECTION_LIMIT).map((record) => (
                    <TokenCard key={record.id} record={record} />
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {tokens.length} total
                </p>
              </>
            )}
          </section>
        </>
      )}

      <MekiFooter />

      <NewSessionDialog
        open={newSessionOpen}
        onOpenChange={setNewSessionOpen}
        namespace={namespace}
        relayUrl={relayUrl}
        enabled={enabled}
      />
      <CreateTokenDialog
        open={createTokenOpen}
        onOpenChange={setCreateTokenOpen}
        onCreated={setCreatedToken}
      />
      <PlaintextDialog result={createdToken} onClose={() => setCreatedToken(null)} />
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
    </div>
  );
}
