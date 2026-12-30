import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { ProviderCreditsOutput } from "../types";

export interface ProviderBalancesOutput {
  success: true;
  items: Record<string, ProviderCreditsOutput>;
}

export interface SyncProviderBalancesOutput {
  success: true;
  items: Record<string, ProviderCreditsOutput>;
  synced: number;
  failed: number;
  fetchedAt: string;
}

const BALANCES_KEY = ["providers", "balances"] as const;

export function useProviderBalances() {
  return useQuery({
    queryKey: BALANCES_KEY,
    queryFn: () => apiFetch<ProviderBalancesOutput>("/api/providers/balances"),
  });
}

export function useSyncProviderBalances() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<SyncProviderBalancesOutput>("/api/providers/sync-balances", {
        method: "POST",
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<ProviderBalancesOutput>(BALANCES_KEY, {
        success: true,
        items: data.items,
      });
    },
  });
}
