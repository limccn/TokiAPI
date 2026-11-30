import { describe, expect, it } from "vitest";
import {
  MIN_LANDSCAPE_FIT_SCALE,
  TERMINAL_CELL_HEIGHT_PX,
  TERMINAL_CELL_WIDTH_PX,
  VIEWER_CHROME_HEIGHT_PX,
  visibleWindowSizeOptions,
  type ViewportSize,
} from "../app/modules/tokimeki/lib/window-size";

const ALL_IDS = ["auto", "60x48", "80x24", "120x40", "120x18"];

function ids(viewport: ViewportSize | null): string[] {
  return visibleWindowSizeOptions(viewport).map((option) => option.id);
}

/** Smallest viewport where `cols`×`rows` still meets the landscape fit scale. */
function fittingViewport(cols: number, rows: number): ViewportSize {
  return {
    width: Math.ceil(cols * TERMINAL_CELL_WIDTH_PX * MIN_LANDSCAPE_FIT_SCALE),
    height:
      Math.ceil(rows * TERMINAL_CELL_HEIGHT_PX * MIN_LANDSCAPE_FIT_SCALE) +
      VIEWER_CHROME_HEIGHT_PX,
  };
}

describe("visibleWindowSizeOptions", () => {
  it("lists five presets before the viewport is known and on a large screen", () => {
    expect(ids(null)).toEqual(ALL_IDS);
    expect(ids({ width: 1440, height: 900 })).toEqual(ALL_IDS);
  });

  it("keeps portrait and Auto when a phone cannot fit a landscape grid", () => {
    expect(ids({ width: 390, height: 844 })).toEqual(["auto", "60x48"]);
  });

  it("hides each landscape preset on its own when that grid does not fit", () => {
    const classic = fittingViewport(80, 24);
    expect(ids({ width: classic.width, height: 900 })).toEqual(["auto", "60x48", "80x24"]);

    // Wide enough for 120 columns, tall enough for 24 rows, too short for 40.
    expect(ids({ width: 900, height: 400 })).toEqual(["auto", "60x48", "80x24", "120x18"]);
  });

  it("keeps the portrait preset on a tiny viewport", () => {
    expect(ids({ width: 200, height: 200 })).toEqual(["auto", "60x48"]);
  });
});
