// Compact console date formatter (24-hour, no year).
import { describe, expect, it } from "vitest";
import { formatCompactDateTime } from "../app/modules/tokimeki/lib/compact-date";

const local = (y: number, m: number, d: number, h: number, min: number) =>
  new Date(y, m - 1, d, h, min).toISOString();

describe("formatCompactDateTime", () => {
  it("renders month/day and 24-hour time", () => {
    expect(formatCompactDateTime(local(2026, 11, 28, 13, 54))).toBe("Nov 28, 13:54");
    expect(formatCompactDateTime(local(2026, 1, 2, 0, 5))).toBe("Jan 2, 00:05");
  });

  it("returns the input unchanged for invalid dates", () => {
    expect(formatCompactDateTime("not-a-date")).toBe("not-a-date");
  });
});
