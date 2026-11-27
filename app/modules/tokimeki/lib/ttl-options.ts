// TTL presets shared by the console dialogs (aligned with the /tokimeki host step).
export type TtlPreset = "1" | "8" | "24" | "168";

export const TTL_OPTIONS: ReadonlyArray<{ id: TtlPreset; label: string }> = [
  { id: "1", label: "1h" },
  { id: "8", label: "8h" },
  { id: "24", label: "24h" },
  { id: "168", label: "7d" },
];

export function ttlSeconds(preset: TtlPreset): number {
  return Number(preset) * 3600;
}
