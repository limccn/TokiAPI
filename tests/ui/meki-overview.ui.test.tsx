// MekiOverviewPage 组件测试（Phase 3A + D1 标题回归锁）。
import { afterEach, describe, expect, it, vi } from "vitest";
import MekiOverviewPage from "@/routes/meki-overview";
import { flushAsyncRender, renderWithProviders, type MountedView } from "./render-helper";

let mounted: MountedView | null = null;

function stubConsoleFetch(tokimekiEnabled: boolean): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/config")) {
        return new Response(
          JSON.stringify({
            apiBaseUrl: "https://api.example.com",
            platformBaseUrl: "https://platform.example.com",
            smsAuthEnabled: false,
            tokimekiEnabled,
            tokimekiRelayUrl: "wss://relay.example.com",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/tokimeki/namespace")) {
        return new Response(JSON.stringify({ namespace: "ab12" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/tokimeki/invites") || url.includes("/api/tokimeki/tokens")) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }),
  );
}

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

describe("MekiOverviewPage（jsdom 组件测试）", () => {
  it("tokimekiEnabled=false：渲染 Tokimeki 标题与未配置空态", async () => {
    stubConsoleFetch(false);
    mounted = renderWithProviders(<MekiOverviewPage />, { initialEntries: ["/meki"] });
    await flushAsyncRender();

    const heading = mounted.container.querySelector("h1");
    expect(heading?.textContent).toBe("Tokimeki");
    expect(mounted.container.textContent).toContain("Tokimeki is not configured");
  });

  it("tokimekiEnabled=true：渲染 Tokimeki 标题、namespace 与 New session 按钮", async () => {
    stubConsoleFetch(true);
    mounted = renderWithProviders(<MekiOverviewPage />, { initialEntries: ["/meki"] });
    await flushAsyncRender();

    const heading = mounted.container.querySelector("h1");
    expect(heading?.textContent).toBe("Tokimeki");
    expect(mounted.container.textContent).toContain("New session");
    expect(mounted.container.textContent).toContain("ab12");
  });
});
