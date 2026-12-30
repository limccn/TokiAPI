// /meki/tokens — full Host JWT management plus CLI configuration guidance.
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { useApiConfig } from "@/hooks/use-api-config";
import { useClampedPagination } from "@/hooks/use-clamped-pagination";
import { PageContainer } from "@/components/layout/page-container";
import { WorkbenchHeader } from "@/components/layout/workbench-header";
import { Button } from "@/components/ui/button";
import { MiniSegment } from "@/components/ui/mini-segment";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { ConsoleTabs } from "@/modules/tokimeki/components/console-tabs";
import { CreateTokenDialog } from "@/modules/tokimeki/components/create-token-dialog";
import { ListPager } from "@/modules/tokimeki/components/list-pager";
import { MekiFooter } from "@/modules/tokimeki/components/meki-footer";
import { PlaintextDialog } from "@/modules/tokimeki/components/plaintext-dialog";
import { TokenCard } from "@/modules/tokimeki/components/token-card";
import { TokenSetupGuide } from "@/modules/tokimeki/components/token-setup-guide";
import { useTokimekiNamespace } from "@/modules/tokimeki/hooks/use-tokimeki-invites";
import { useTokimekiTokens } from "@/modules/tokimeki/hooks/use-tokimeki-tokens";
import {
  CONSOLE_PAGE_SIZE,
  filterTokensByStatus,
} from "@/modules/tokimeki/lib/console-list";
import type { TokenStatus } from "@/modules/tokimeki/lib/token-status";
import type { CreateTokimekiTokenOutput } from "@/modules/tokimeki/types";

const STATUS_OPTIONS: ReadonlyArray<{ id: TokenStatus; label: string }> = [
  { id: "active", label: "Active" },
  { id: "expired", label: "Expired" },
];

export default function MekiTokensPage() {
  const config = useApiConfig();
  const enabled = config.data?.tokimekiEnabled === true;
  const relayUrl = config.data?.tokimekiRelayUrl ?? "";
  const tokensQuery = useTokimekiTokens(enabled);
  const namespaceQuery = useTokimekiNamespace(enabled);

  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<CreateTokimekiTokenOutput | null>(null);
  const [statusFilter, setStatusFilter] = useState<TokenStatus>("active");
  const items = tokensQuery.data?.items ?? [];
  const filteredTokens = filterTokensByStatus(items, statusFilter);
  const { page: safePage, setPage, pageItems } = useClampedPagination(filteredTokens);

  if (config.isLoading) {
    return (
      <div className="flex min-h-screen flex-col">
        <WorkbenchHeader title="Tokens" />
        <PageContainer>
          <PageLoading />
        </PageContainer>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="flex min-h-screen flex-col">
        <WorkbenchHeader title="Tokens" />
        <PageContainer>
          <EmptyState
            title="Tokimeki is not configured"
            description="Set TOKIMEKI_JWT_PRIVATE_JWK to enable token issuing. The relay consumes the public key from /api/tokimeki/jwks.json."
          />
        </PageContainer>
      </div>
    );
  }

  const namespace = namespaceQuery.data?.namespace;

  return (
    <div className="flex min-h-screen flex-col">
      <WorkbenchHeader
        title="Tokens"
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <KeyRound aria-hidden="true" />
            Create token
          </Button>
        }
      />
      <ConsoleTabs />
      <PageContainer>

      {relayUrl.length === 0 ? (
        <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          TOKIMEKI_RELAY_URL is not configured; the configuration examples below cannot reach a
          relay.
        </p>
      ) : null}

      {items.length > 0 ? (
        <div className="mb-3">
          <MiniSegment<TokenStatus>
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value);
              setPage(0);
            }}
            ariaLabel="Filter tokens by status"
            options={STATUS_OPTIONS}
          />
        </div>
      ) : null}

      {tokensQuery.isLoading ? <PageLoading /> : null}
      {tokensQuery.isError ? (
        <ErrorState
          message={tokensQuery.error instanceof Error ? tokensQuery.error.message : undefined}
          onRetry={() => void tokensQuery.refetch()}
        />
      ) : null}
      {tokensQuery.data !== undefined && items.length === 0 ? (
        <EmptyState
          title="No tokens yet"
          description="Create a token to host a tokimeki session."
        />
      ) : null}
      {items.length > 0 && filteredTokens.length === 0 && !tokensQuery.isError ? (
        <EmptyState
          title={`No ${statusFilter} tokens`}
          description="Try another status filter."
        />
      ) : null}

      {pageItems.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {pageItems.map((record) => (
              <TokenCard key={record.id} record={record} />
            ))}
          </div>
          <ListPager
            page={safePage}
            pageSize={CONSOLE_PAGE_SIZE}
            total={filteredTokens.length}
            label="Tokens pagination"
            onPageChange={setPage}
          />
        </>
      ) : null}

      <TokenSetupGuide namespace={namespace} relayUrl={relayUrl} />

      <MekiFooter />

      <CreateTokenDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(result) => {
          setCreated(result);
          // A new token is always active: switch to that view so it is visible.
          setStatusFilter("active");
          setPage(0);
        }}
      />
      <PlaintextDialog result={created} onClose={() => setCreated(null)} />
      </PageContainer>
    </div>
  );
}
