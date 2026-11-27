// Compound session input helpers (fixed namespace + editable slug).
import { describe, expect, it } from "vitest";
import {
  composeSessionId,
  normalizeSessionSlug,
} from "../app/modules/tokimeki/lib/session-input";

describe("normalizeSessionSlug", () => {
  it("strips the leading namespace prefix", () => {
    expect(normalizeSessionSlug("c6a2", "c6a2.steady-otter")).toBe("steady-otter");
    expect(normalizeSessionSlug("c6a2", "  c6a2.steady-otter  ")).toBe("steady-otter");
  });

  it("does not strip a different namespace or a bare slug", () => {
    expect(normalizeSessionSlug("c6a2", "other.steady-otter")).toBe("other.steady-otter");
    expect(normalizeSessionSlug("c6a2", "steady-otter")).toBe("steady-otter");
  });

  it("returns the raw value when the namespace is empty", () => {
    expect(normalizeSessionSlug("", "c6a2.steady-otter")).toBe("c6a2.steady-otter");
  });
});

describe("composeSessionId", () => {
  it("prefixes a bare slug", () => {
    expect(composeSessionId("c6a2", "steady-otter", "fallback")).toBe("c6a2.steady-otter");
  });

  it("accepts a pasted full session id without duplicating the prefix", () => {
    expect(composeSessionId("c6a2", "c6a2.steady-otter", "fallback")).toBe(
      "c6a2.steady-otter",
    );
  });

  it("falls back to the generated slug when the input is empty", () => {
    expect(composeSessionId("c6a2", "", "brave-lynx")).toBe("c6a2.brave-lynx");
  });

  it("rejects invalid characters", () => {
    expect(() => composeSessionId("c6a2", "bad slug", "fallback")).toThrow(
      /letters, digits, dot, dash and underscore/,
    );
  });

  it("enforces the 64-character server cap", () => {
    const slug59 = "a".repeat(59);
    const slug60 = "a".repeat(60);
    // "c6a2." (5) + 59 = 64 → allowed; 65 → rejected.
    expect(composeSessionId("c6a2", slug59, "fallback")).toBe(`c6a2.${slug59}`);
    expect(() => composeSessionId("c6a2", slug60, "fallback")).toThrow(
      /letters, digits, dot, dash and underscore/,
    );
  });

  it("throws when the namespace is empty", () => {
    expect(() => composeSessionId("", "steady-otter", "fallback")).toThrow(
      /namespace is required/,
    );
  });
});
