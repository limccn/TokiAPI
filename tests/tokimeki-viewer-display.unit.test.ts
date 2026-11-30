// Web viewer display negotiation: resolve the host's fixed logical grid from the
// relay's welcome/presence `clients[]` echo and parse `display-size` messages.
import { describe, expect, it } from "vitest";
import {
  computeFixedLayout,
  parseDisplaySize,
  resolveHostFixed,
} from "../app/modules/tokimeki/viewer/display";

describe("resolveHostFixed", () => {
  it("returns null for legacy or malformed client lists", () => {
    expect(resolveHostFixed(undefined)).toBeNull();
    expect(resolveHostFixed(null)).toBeNull();
    expect(resolveHostFixed({})).toBeNull();
    expect(resolveHostFixed([])).toBeNull();
    expect(resolveHostFixed([{ role: "host" }])).toBeNull();
    expect(resolveHostFixed([{ role: "host", capabilities: {} }])).toBeNull();
  });

  it("reads display.fixed from the host entry", () => {
    expect(
      resolveHostFixed([
        { role: "viewer", capabilities: { display: { modes: ["viewport"] } } },
        { role: "host", capabilities: { display: { modes: ["fixed-grid"], fixed: { cols: 120, rows: 40 } } } },
      ]),
    ).toEqual({ cols: 120, rows: 40 });
  });

  it("prefers the host entry over an earlier fallback", () => {
    expect(
      resolveHostFixed([
        { role: "observer", capabilities: { display: { fixed: { cols: 80, rows: 24 } } } },
        { role: "host", capabilities: { display: { fixed: { cols: 120, rows: 40 } } } },
      ]),
    ).toEqual({ cols: 120, rows: 40 });
  });

  it("falls back to any client with display.fixed when role is missing", () => {
    expect(
      resolveHostFixed([{ capabilities: { display: { fixed: { cols: 100, rows: 30 } } } }]),
    ).toEqual({ cols: 100, rows: 30 });
  });

  it("ignores invalid fixed sizes", () => {
    expect(
      resolveHostFixed([
        { role: "host", capabilities: { display: { fixed: { cols: 0, rows: 40 } } } },
        { role: "viewer", capabilities: { display: { fixed: { cols: "120", rows: 40 } } } },
      ]),
    ).toBeNull();
  });

  it("applies the protocol dimension and cell limits to host fixed sizes", () => {
    // Exactly at both limits: 10000 x 400 = 4_000_000 cells.
    expect(
      resolveHostFixed([
        { role: "host", capabilities: { display: { fixed: { cols: 10000, rows: 400 } } } },
      ]),
    ).toEqual({ cols: 10000, rows: 400 });
    // One side above MAX_TERMINAL_DIMENSION.
    expect(
      resolveHostFixed([
        { role: "host", capabilities: { display: { fixed: { cols: 10001, rows: 1 } } } },
      ]),
    ).toBeNull();
    // Above MAX_TERMINAL_CELLS (10000 x 401 = 4_010_000).
    expect(
      resolveHostFixed([
        { role: "host", capabilities: { display: { fixed: { cols: 10000, rows: 401 } } } },
      ]),
    ).toBeNull();
    // Non-integer dimensions are not usable grids.
    expect(
      resolveHostFixed([
        { role: "host", capabilities: { display: { fixed: { cols: 120, rows: 40.5 } } } },
      ]),
    ).toBeNull();
  });

  it("skips an invalid fallback entry and keeps looking", () => {
    expect(
      resolveHostFixed([
        { capabilities: { display: { fixed: { cols: 10001, rows: 1 } } } },
        { role: "observer", capabilities: { display: { fixed: { cols: 80, rows: 24 } } } },
      ]),
    ).toEqual({ cols: 80, rows: 24 });
  });
});

describe("parseDisplaySize", () => {
  it("accepts legal v1 display-size messages", () => {
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 40, rows: 80 })).toEqual({
      cols: 40,
      rows: 80,
    });
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 1, rows: 1 })).toEqual({
      cols: 1,
      rows: 1,
    });
    // Exactly at both protocol limits (10000 x 400 = 4_000_000 cells).
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 10000, rows: 400 })).toEqual({
      cols: 10000,
      rows: 400,
    });
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 400, rows: 10000 })).toEqual({
      cols: 400,
      rows: 10000,
    });
    // Unknown extra fields are ignored, like every loose v1 control message.
    expect(
      parseDisplaySize({ v: 1, type: "display-size", cols: 40, rows: 80, extra: true }),
    ).toEqual({ cols: 40, rows: 80 });
  });

  it("rejects non-integer or non-positive dimensions", () => {
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 0, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 40, rows: 0 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: -40, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 40.5, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 40, rows: 80.1 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: Number.NaN, rows: 80 })).toBeNull();
    expect(
      parseDisplaySize({ v: 1, type: "display-size", cols: Number.POSITIVE_INFINITY, rows: 80 }),
    ).toBeNull();
  });

  it("rejects non-numeric, missing or oversized dimensions", () => {
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: "40", rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 40 })).toBeNull();
    // One side above MAX_TERMINAL_DIMENSION (10000).
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 10001, rows: 1 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 40, rows: 10001 })).toBeNull();
    // Above MAX_TERMINAL_CELLS (4_000_000): 2001 x 2000 = 4_002_000.
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 2001, rows: 2000 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size", cols: 10000, rows: 401 })).toBeNull();
  });

  it("rejects wrong versions, wrong types and non-objects", () => {
    expect(parseDisplaySize({ v: 2, type: "display-size", cols: 40, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ type: "display-size", cols: 40, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display_size", cols: 40, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, type: "display-size2", cols: 40, rows: 80 })).toBeNull();
    expect(parseDisplaySize({ v: 1, cols: 40, rows: 80 })).toBeNull();
    expect(parseDisplaySize(null)).toBeNull();
    expect(parseDisplaySize(undefined)).toBeNull();
    expect(parseDisplaySize([])).toBeNull();
    expect(parseDisplaySize([{ v: 1, type: "display-size", cols: 40, rows: 80 }])).toBeNull();
    expect(parseDisplaySize("display-size")).toBeNull();
    expect(parseDisplaySize(42)).toBeNull();
  });
});

describe("computeFixedLayout", () => {
  it("never upscales a grid that already fits", () => {
    expect(computeFixedLayout(1200, 800, 840, 600)).toEqual({ scale: 1 });
  });

  it("shrinks uniformly to fit the limiting axis", () => {
    expect(computeFixedLayout(600, 400, 840, 600)).toEqual({
      scale: 400 / 600,
    });
  });

  it("does not enlarge a very small grid", () => {
    expect(computeFixedLayout(1000, 1000, 100, 100)).toEqual({ scale: 1 });
  });

  it("returns null for unusable dimensions", () => {
    expect(computeFixedLayout(0, 400, 840, 600)).toBeNull();
    expect(computeFixedLayout(600, 0, 840, 600)).toBeNull();
    expect(computeFixedLayout(600, 400, 0, 600)).toBeNull();
    expect(computeFixedLayout(Number.NaN, 400, 840, 600)).toBeNull();
  });
});
