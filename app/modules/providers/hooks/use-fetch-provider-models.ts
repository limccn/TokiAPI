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

export interface FetchModelsPreviewInput {
  type: "openai" | "anthropic" | "gemini" | "custom";
  baseUrl: string;
  apiKey: string;
}

export function useFetchProviderModelsPreview() {
  return useMutation({
    mutationFn: (input: FetchModelsPreviewInput) =>
      apiFetch<{ success: true; models: string[] }>("/api/providers/fetch-models-preview", {
        method: "POST",
        body: JSON.stringify(input),
      }),
  });
}
