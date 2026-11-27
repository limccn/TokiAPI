// /meki/tokens — full Host JWT management.
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { useApiConfig } from "@/hooks/use-api-config";
import { PageContainer } from "@/components/layout/page-container";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { ConsoleTabs } from "@/modules/tokimeki/components/console-tabs";
import { CreateTokenDialog } from "@/modules/tokimeki/components/create-token-dialog";
import { PlaintextDialog } from "@/modules/tokimeki/components/plaintext-dialog";
import { TokenCard } from "@/modules/tokimeki/components/token-card";
import { useTokimekiTokens } from "@/modules/tokimeki/hooks/use-tokimeki-tokens";
import type { CreateTokimekiTokenOutput } from "@/modules/tokimeki/types";

export default function MekiTokensPage() {
  const config = useApiConfig();
  const enabled = config.data?.tokimekiEnabled === true;
  const tokensQuery = useTokimekiTokens(enabled);

  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<CreateTokimekiTokenOutput | null>(null);

  if (config.isLoading) {
    return (
      <PageContainer>
        <PageHeader title="Tokens" />
        <PageLoading />
      </PageContainer>
    );
  }

  if (!enabled) {
    return (
      <PageContainer>
        <PageHeader title="Tokens" />
        <EmptyState
          title="Tokimeki is not configured"
          description="Set TOKIMEKI_JWT_PRIVATE_JWK to enable token issuing. The relay consumes the public key from /api/tokimeki/jwks.json."
        />
      </PageContainer>
    );
  }

  const items = tokensQuery.data?.items ?? [];

  return (
    <PageContainer>
      <PageHeader
        title="Tokens"
        description="Long-lived Host JWTs for the tokimeki relay (ES256)."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <KeyRound aria-hidden="true" />
            Create token
          </Button>
        }
      />
      <ConsoleTabs />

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

      {items.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {items.map((record) => (
              <TokenCard key={record.id} record={record} />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {items.length} total. Tokens cannot be revoked — expiry or key rotation is the only
            way to invalidate one.
          </p>
        </>
      ) : null}

      <CreateTokenDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={setCreated}
      />
      <PlaintextDialog result={created} onClose={() => setCreated(null)} />
    </PageContainer>
  );
}
