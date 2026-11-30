import { useEffect, useState } from "react";
import {
  visibleWindowSizeOptions,
  type ViewportSize,
  type WindowSizeOption,
  type WindowSizePreset,
} from "../lib/window-size";

function useViewportSize(): ViewportSize | null {
  const [viewport, setViewport] = useState<ViewportSize | null>(null);
  useEffect(() => {
    const update = (): void => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return viewport;
}

/**
 * Presets that fit the current viewport. A selected landscape size that no
 * longer fits is reset to Auto during render.
 */
export function useWindowSizeOptions(
  value: WindowSizePreset,
  onChange: (next: WindowSizePreset) => void,
): readonly WindowSizeOption[] {
  const options = visibleWindowSizeOptions(useViewportSize());
  if (!options.some((option) => option.id === value)) {
    onChange("auto");
  }
  return options;
}
