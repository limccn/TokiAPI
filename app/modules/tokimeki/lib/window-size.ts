// Window-size presets shared by /tokimeki and /meki.
//
// Landscape presets are hidden when the viewer could not show that grid at a
// readable scale. The cell size matches the web viewer's 14px monospace grid.

export type WindowSizePreset = "auto" | "60x48" | "80x24" | "120x40" | "120x18";

export interface WindowSizeOption {
  readonly id: WindowSizePreset;
  readonly label: string;
  readonly cols: number | null;
  readonly rows: number | null;
  /** Portrait and Auto stay available on every screen. */
  readonly orientation: "any" | "portrait" | "landscape";
}

export const WINDOW_SIZE_OPTIONS: readonly WindowSizeOption[] = [
  { id: "auto", label: "Auto", cols: null, rows: null, orientation: "any" },
  { id: "60x48", label: "60×48", cols: 60, rows: 48, orientation: "portrait" },
  { id: "80x24", label: "80×24", cols: 80, rows: 24, orientation: "landscape" },
  { id: "120x40", label: "120×40", cols: 120, rows: 40, orientation: "landscape" },
  { id: "120x18", label: "120×18", cols: 120, rows: 18, orientation: "landscape" },
];

/** CSS pixels of one cell at the viewer's fontSize 14. */
export const TERMINAL_CELL_WIDTH_PX = 8.4;
export const TERMINAL_CELL_HEIGHT_PX = 17;
/** Header above the terminal grid, reserved before the fit check. */
export const VIEWER_CHROME_HEIGHT_PX = 40;
/**
 * A landscape preset is hidden when fitting it would shrink the grid below this.
 * 1 would drop 120-column sizes on most laptops; 0.8 keeps them on a tablet
 * and hides them on a phone.
 */
export const MIN_LANDSCAPE_FIT_SCALE = 0.8;

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export function landscapePresetFits(
  cols: number,
  rows: number,
  viewport: ViewportSize,
): boolean {
  const availableHeight = viewport.height - VIEWER_CHROME_HEIGHT_PX;
  if (viewport.width <= 0 || availableHeight <= 0) return false;
  const scale = Math.min(
    viewport.width / (cols * TERMINAL_CELL_WIDTH_PX),
    availableHeight / (rows * TERMINAL_CELL_HEIGHT_PX),
  );
  return scale >= MIN_LANDSCAPE_FIT_SCALE;
}

/** `null` viewport (SSR / before measure) keeps every preset, so hydration matches. */
export function visibleWindowSizeOptions(
  viewport: ViewportSize | null,
): readonly WindowSizeOption[] {
  if (viewport === null) return WINDOW_SIZE_OPTIONS;
  return WINDOW_SIZE_OPTIONS.filter((option) => {
    if (option.orientation !== "landscape" || option.cols === null || option.rows === null) {
      return true;
    }
    return landscapePresetFits(option.cols, option.rows, viewport);
  });
}
