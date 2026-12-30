import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { TestProviderInput, TestProviderOutput } from "../types";

export type TestProviderArgs =
  | number
  | ({ id: number } & TestProviderInput);

/**
 * POST /api/providers/:id/test — 上游协议探测（admin；支持指定 model 与 category）。
 * 刻意不 invalidate `["providers"]`（无副作用）。
 */
export function useTestProvider() {
  return useMutation({
    mutationFn: (args: TestProviderArgs) => {
      const id = typeof args === "number" ? args : args.id;
      const body: TestProviderInput | undefined =
        typeof args === "number"
          ? undefined
          : {
              ...(args.model ? { model: args.model } : {}),
              ...(args.category ? { category: args.category } : {}),
            };
      const hasBody = body !== undefined && Object.keys(body).length > 0;
      return apiFetch<TestProviderOutput>(`/api/providers/${id}/test`, {
        method: "POST",
        ...(hasBody ? { body: JSON.stringify(body) } : {}),
      });
    },
  });
}
