import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { ProviderCreditsOutput } from "../types";

/** POST /api/providers/:id/credits — 连通性探活后查询支持厂商的可用 Credit 余额（只读）。 */
export function useProviderCredits() {
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<ProviderCreditsOutput>(`/api/providers/${id}/credits`, { method: "POST" }),
  });
}
