import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

export function useFetchProviderModels() {
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<{ success: true; models: string[] }>(`/api/providers/${id}/fetch-models`, {
        method: "POST",
      }),
  });
}
