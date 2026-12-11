// /meki/sessions — full session share-link management.
import { useState } from "react";
import { Plus } from "lucide-react";
import { useApiConfig } from "@/hooks/use-api-config";
import { PageContainer } from "@/components/layout/page-container";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { MiniSegment } from "@/components/ui/mini-segment";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { ConsoleTabs } from "@/modules/tokimeki/components/console-tabs";
import { ListPager } from "@/modules/tokimeki/components/list-pager";
import { MekiFooter } from "@/modules/tokimeki/components/meki-footer";
import { NewSessionDialog } from "@/modules/tokimeki/components/new-session-dialog";
import { RevokeInviteDialog } from "@/modules/tokimeki/components/revoke-invite-dialog";
import { SessionCard } from "@/modules/tokimeki/components/session-card";
import { ShareSessionDialog } from "@/modules/tokimeki/components/share-session-dialog";
import {
  useTokimekiInvites,
  useTokimekiNamespace,
} from "@/modules/tokimeki/hooks/use-tokimeki-invites";
import {
  CONSOLE_PAGE_SIZE,
  filterInvitesByStatus,
  paginate,
  type InviteStatusFilter,
} from "@/modules/tokimeki/lib/console-list";
import type { InviteSummaryOutput } from "@/modules/tokimeki/types";

const STATUS_OPTIONS: ReadonlyArray<{ id: InviteStatusFilter; label: string }> = [
  { id: "active", label: "Active" },
  { id: "revoked", label: "Revoked" },
  { id: "expired", label: "Expired" },
];

export default function MekiSessionsPage() {
  const config = useApiConfig();
  const enabled = config.data?.tokimekiEnabled === true;
  const relayUrl = config.data?.tokimekiRelayUrl ?? "";

  const invitesQuery = useTokimekiInvites(enabled);
  const namespaceQuery = useTokimekiNamespace(enabled);

  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<InviteSummaryOutput | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InviteSummaryOutput | null>(null);
  const [statusFilter, setStatusFilter] = useState<InviteStatusFilter>("active");
  const [page, setPage] = useState(0);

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
  const filteredInvites = filterInvitesByStatus(invites, statusFilter);
  const { pageItems, safePage } = paginate(filteredInvites, page);
  // paginate() clamps only the rendered slice; sync the state so a later list
  // growth cannot resurrect an out-of-range page (render-time adjustment).
  if (safePage !== page) {
    setPage(safePage);
  }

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

      {invites.length > 0 ? (
        <div className="mb-3">
          <MiniSegment<InviteStatusFilter>
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value);
              setPage(0);
            }}
            ariaLabel="Filter sessions by status"
            options={STATUS_OPTIONS}
          />
        </div>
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
      {invites.length > 0 && filteredInvites.length === 0 && !invitesQuery.isError ? (
        <EmptyState
          title={`No ${statusFilter} sessions`}
          description="Try another status filter."
        />
      ) : null}

      {pageItems.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {pageItems.map((invite) => (
              <SessionCard
                key={invite.id}
                invite={invite}
                onShare={setShareTarget}
                onRevoke={setRevokeTarget}
              />
            ))}
          </div>
          <ListPager
            page={safePage}
            pageSize={CONSOLE_PAGE_SIZE}
            total={filteredInvites.length}
            label="Sessions pagination"
            onPageChange={setPage}
          />
          <p className="mt-3 text-xs text-muted-foreground">
            Codes are stored as hashes. Use Share on a row to create another link; old URLs
            cannot be recovered.
          </p>
        </>
      ) : null}

      <MekiFooter />

      <NewSessionDialog
        open={newSessionOpen}
        onOpenChange={setNewSessionOpen}
        namespace={namespace}
        relayUrl={relayUrl}
        enabled={enabled}
        onCreated={() => {
          // A new invite is always active: switch to that view so it is visible.
          setStatusFilter("active");
          setPage(0);
        }}
      />
      {shareTarget === null ? null : (
        <ShareSessionDialog
          key={shareTarget.id}
          invite={shareTarget}
          relayUrl={relayUrl}
          onCreated={() => {
            // Share also creates an active invite on mount: reveal it like the
            // New session flow so a later page / non-active filter cannot hide it.
            setStatusFilter("active");
            setPage(0);
          }}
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
