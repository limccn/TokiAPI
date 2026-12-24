// TerminalPage 组件降级态冒烟测试（Phase 3A）。
import { afterEach, describe, expect, it } from "vitest";
import TerminalPage from "@/modules/tokimeki/viewer/terminal-page";
import { flushAsyncRender, renderWithProviders, type MountedView } from "./render-helper";

let mounted: MountedView | null = null;

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  window.location.hash = "";
});

describe("TerminalPage（jsdom 组件测试）", () => {
  it("无 #t-<code> fragment 时安全渲染终端壳而不崩溃", async () => {
    window.location.hash = "";
    mounted = renderWithProviders(<TerminalPage />);
    await flushAsyncRender();

    expect(mounted.container.textContent).toContain("tokimeki");
    expect(mounted.container.textContent).toContain("viewer");
  });
});
