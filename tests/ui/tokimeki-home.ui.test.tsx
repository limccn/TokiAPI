// TokimekiHomePage 组件冒烟与步骤流转测试（Phase 3A）。
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TokimekiHomePage from "@/routes/tokimeki-home";
import { flushAsyncRender, renderWithProviders, type MountedView } from "./render-helper";

let mounted: MountedView | null = null;

function stubApiFetch(tokimekiEnabled = true): void {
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
      if (url.includes("/api/auth/get-session")) {
        return new Response(JSON.stringify(null), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: { message: "not found" } }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }),
  );
}

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
  document.cookie = "tokimeki_skip_install=; max-age=0; path=/";
});

describe("TokimekiHomePage（jsdom 组件测试）", () => {
  it("默认 /tokimeki 停在 Step 1 Install，点击 Next 进入 Step 2 并可切换 Attach", async () => {
    stubApiFetch(true);
    mounted = renderWithProviders(<TokimekiHomePage />, { initialEntries: ["/tokimeki"] });
    await flushAsyncRender();

    expect(mounted.container.textContent).toContain("npm install -g @limccn/tokimeki@latest");

    const nextButton = Array.from(mounted.container.querySelectorAll("button")).find((btn) =>
      /next/i.test(btn.textContent ?? ""),
    );
    expect(nextButton).toBeDefined();
    act(() => {
      nextButton?.click();
    });
    await flushAsyncRender();

    // 进入 Step 2：包含 Host / Attach 分段按钮
    const attachTab = Array.from(mounted.container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "Attach",
    );
    expect(attachTab).toBeDefined();
    act(() => {
      attachTab?.click();
    });
    await flushAsyncRender();

    expect(mounted.container.textContent).toContain("Redeem a share link");
    expect(mounted.container.textContent).toContain("Or attach manually");
  });

  it("/tokimeki/host 直达 Step 2 Host，跳过安装步", async () => {
    stubApiFetch(true);
    mounted = renderWithProviders(<TokimekiHomePage />, { initialEntries: ["/tokimeki/host"] });
    await flushAsyncRender();

    expect(mounted.container.textContent).toContain("Tokimeki · Host");
    expect(mounted.container.textContent).not.toContain("Skip next time");
  });
});
