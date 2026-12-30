// Provider 模块类型：复用后端 Zod schema 推导（spec type-safety.md）。
import type {
  ProviderResponse,
  ProviderType,
  ProviderAuthMode,
  CreateProviderInput,
  UpdateProviderInput,
  ThinkingMode,
  ProbeFace,
  ProbeDialect,
  ProviderProbeResult,
  TestProviderInput,
  TestProviderOutput,
  ProviderCreditsOutput,
  DeclareEndpointInput,
  ProviderPingResult,
  PingProviderOutput,
  ProviderProtocols,
  ProviderPresetArchive,
  ListProviderPresetsOutput,
} from "../../../src/routes/providers/types";

export type {
  ProviderResponse,
  ProviderType,
  ProviderAuthMode,
  CreateProviderInput,
  UpdateProviderInput,
  ThinkingMode,
  ProbeFace,
  ProbeDialect,
  ProviderProbeResult,
  TestProviderInput,
  TestProviderOutput,
  ProviderCreditsOutput,
  DeclareEndpointInput,
  ProviderPingResult,
  PingProviderOutput,
  ProviderProtocols,
  ProviderPresetArchive,
  ListProviderPresetsOutput,
};

export interface ListProvidersOutput {
  success: true;
  items: ProviderResponse[];
}
