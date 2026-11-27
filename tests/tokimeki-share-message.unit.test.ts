// Share-message template (hub + /meki surfaces). Pure function, no env.
import { describe, expect, it } from "vitest";
import { buildShareMessage } from "../app/modules/tokimeki/lib/share-message";

describe("buildShareMessage", () => {
  it("renders the base template with URL + session only", () => {
    expect(
      buildShareMessage({
        url: "https://tokiapi.app/#t-abc",
        session: "c6a2.steady-otter",
      }),
    ).toBe(
      [
        "I created a shared session on Tokimeki.",
        "Join: https://tokiapi.app/#t-abc",
        "Session: c6a2.steady-otter",
      ].join("\n"),
    );
  });

  it("adds Token and Passcode when provided", () => {
    expect(
      buildShareMessage({
        url: "https://tokiapi.app/#t-abc",
        session: "c6a2.steady-otter",
        token: "482613",
        passcode: "731942",
      }),
    ).toBe(
      [
        "I created a shared session on Tokimeki.",
        "Join: https://tokiapi.app/#t-abc",
        "Session: c6a2.steady-otter",
        "Token: 482613",
        "Passcode: 731942",
      ].join("\n"),
    );
  });

  it("omits empty optional values", () => {
    expect(
      buildShareMessage({
        url: "https://tokiapi.app/#t-abc",
        session: "c6a2.steady-otter",
        token: "",
        passcode: "",
      }),
    ).not.toContain("Token:");
    expect(
      buildShareMessage({
        url: "https://tokiapi.app/#t-abc",
        session: "c6a2.steady-otter",
        token: "",
        passcode: "",
      }),
    ).not.toContain("Passcode:");
  });
});
