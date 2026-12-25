// Unified /tokimeki Workspace UI tests (covers /tokimeki, /tokimeki/host, /tokimeki/attach#t-<code>,
// /tokimeki#import=<code> handoff, 3-col/4-pane split, 3-layer keypad, and demo spawn-shell).
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as useSessionModule from "@/hooks/use-session";
import TokimekiWorkspacePage from "@/routes/tokimeki-workspace";
import { writeWorkspaceHandoff } from "@/modules/tokimeki/workbench/handoff";
import { WORKBENCH_STORAGE_KEY } from "@/modules/tokimeki/workbench/storage";
import { flushAsyncRender, renderWithProviders, type MountedView } from "./render-helper";

let mounted: MountedView | null = null;

function mockAuthAndApis(options: { signedIn: boolean; namespace?: string }): void {
  vi.spyOn(useSessionModule, "useSession").mockReturnValue({
    isMounted: true,
    isPending: false,
    isRefetching: false,
    error: null,
    user: options.signedIn
      ? {
          id: "u1",
          email: "dev@tokiapi.app",
          name: "limccn",
          image: null,
          role: "admin",
          status: "active",
          balance: 0,
        }
      : null,
  });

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
            tokimekiEnabled: true,
            tokimekiRelayUrl: "wss://relay.example.com",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/tokimeki/namespace") && options.signedIn) {
        return new Response(
          JSON.stringify({ success: true, namespace: options.namespace ?? "c6a2k" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/tokimeki/attach")) {
        return new Response(
          JSON.stringify({
            success: true,
            session: "c6a2k.live-shell",
            mode: "viewer",
            passcodeRequired: true,
            expiresAt: new Date(Date.now() + 18 * 3_600_000).toISOString(),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: { message: "not found" } }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }),
  );
}

beforeEach(() => {
  window.localStorage.removeItem(WORKBENCH_STORAGE_KEY);
  window.sessionStorage.clear();
  document.cookie = "tokimeki_skip_install=; max-age=0; path=/";
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.removeItem(WORKBENCH_STORAGE_KEY);
  window.sessionStorage.clear();
});

describe("Tokimeki Unified Workspace（/tokimeki jsdom 组件测试）", () => {
  it("未登录用户访问 /tokimeki 进入 Anonymous 工作区，并可加载 Demo 验证 3 列/4 屏与三层键盘", async () => {
    mockAuthAndApis({ signedIn: false });
    mounted = renderWithProviders(<TokimekiWorkspacePage />, {
      initialEntries: ["/tokimeki"],
    });
    await flushAsyncRender();

    const heading = mounted.container.querySelector("h1");
    expect(heading?.textContent).toBe("Anonymous");
    expect(mounted.container.textContent).toContain("Guest");
    expect(mounted.container.textContent).toContain("No active sessions");

    // 浏览器本地存储持久化校验
    const saved = window.localStorage.getItem(WORKBENCH_STORAGE_KEY);
    expect(saved).not.toBeNull();
    expect(saved).toContain("Anonymous");

    // 点击 Load Demo 加载多屏演示数据
    const demoBtn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Load interactive demo"]',
    );
    expect(demoBtn).not.toBeNull();
    act(() => {
      demoBtn?.click();
    });
    await flushAsyncRender();
    expect(mounted.container.textContent).toContain("Claude Code · quick-share");

    // 融合折叠
    const collapseBtn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse Anonymous"]',
    );
    act(() => {
      collapseBtn?.click();
    });
    await flushAsyncRender();
    expect(
      mounted.container.querySelector('button[aria-label="Expand Anonymous"]'),
    ).not.toBeNull();

    // 切换 3 列分屏 & 4 屏网格
    const col3Btn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Split 3 columns"]',
    );
    act(() => {
      col3Btn?.click();
    });
    await flushAsyncRender();
    expect(col3Btn?.getAttribute("aria-pressed")).toBe("true");
    expect(mounted.container.querySelectorAll('[role="separator"]').length).toBe(2);

    const grid4Btn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Split 4 panes (2x2)"]',
    );
    act(() => {
      grid4Btn?.click();
    });
    await flushAsyncRender();
    expect(grid4Btn?.getAttribute("aria-pressed")).toBe("true");
    expect(mounted.container.querySelectorAll("section").length).toBe(4);
    expect(mounted.container.querySelectorAll('[role="separator"]').length).toBe(3);

    // 展开统一快捷按键栏并在 Keys / Agent / Slash 三层间切换
    const toggleBtn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle Agent keypad"]',
    );
    act(() => {
      toggleBtn?.click();
    });
    await flushAsyncRender();
    expect(mounted.container.textContent).toContain("Esc");

    const agentTab = mounted.container.querySelector<HTMLButtonElement>(
      'button[role="tab"][aria-label="Agent"]',
    );
    act(() => {
      agentTab?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    await flushAsyncRender();
    expect(mounted.container.textContent).toContain("1·Yes");

    const slashTab = mounted.container.querySelector<HTMLButtonElement>(
      'button[role="tab"][aria-label="Slash"]',
    );
    act(() => {
      slashTab?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    await flushAsyncRender();
    expect(mounted.container.textContent).toContain("/plan");
  });

  it("/tokimeki/host 自动打开统一弹窗的 Host 标签（含 CLI 安装命令）", async () => {
    mockAuthAndApis({ signedIn: false });
    mounted = renderWithProviders(<TokimekiWorkspacePage />, {
      initialEntries: ["/tokimeki/host"],
    });
    await flushAsyncRender();

    const hostTab = mounted.container.querySelector<HTMLButtonElement>(
      'button[role="tab"][aria-selected="true"]',
    );
    expect(hostTab?.textContent).toContain("Host");
    expect(mounted.container.textContent).toContain("npm install -g @limccn/tokimeki@latest");
    expect(mounted.container.textContent).toContain("Generate");
  });

  it("/tokimeki/attach#t-<code> 自动打开 Attach 弹窗并展示 QR 与邀请码", async () => {
    mockAuthAndApis({ signedIn: false });
    mounted = renderWithProviders(<TokimekiWorkspacePage />, {
      initialEntries: ["/tokimeki/attach#t-k8m2x9p5q7w3r6t8"],
    });
    await flushAsyncRender();

    const attachTab = mounted.container.querySelector<HTMLButtonElement>(
      'button[role="tab"][aria-selected="true"]',
    );
    expect(attachTab?.textContent).toContain("Attach");
    const input = mounted.container.querySelector<HTMLInputElement>("#wb-attach-link");
    expect(input?.value).toBe("k8m2x9p5q7w3r6t8");
  });

  it("已登录用户默认工作区为个人 namespace，同时保留 Anonymous 工作区", async () => {
    mockAuthAndApis({ signedIn: true, namespace: "c6a2k" });
    mounted = renderWithProviders(<TokimekiWorkspacePage />, {
      initialEntries: ["/tokimeki"],
    });
    await flushAsyncRender();
    await flushAsyncRender();

    const heading = mounted.container.querySelector("h1");
    expect(heading?.textContent).toBe("c6a2k");
    expect(mounted.container.textContent).toContain("c6a2k");
    expect(mounted.container.textContent).toContain("Anonymous");
    expect(mounted.container.textContent).toContain("dev@tokiapi.app");
  });

  it("支持通过 /tokimeki#import=<code> + sessionStorage 无感交接真实连接并显示有效期", async () => {
    mockAuthAndApis({ signedIn: false });
    const expiresAt = new Date(Date.now() + 18 * 3_600_000).toISOString();
    writeWorkspaceHandoff({
      code: "k8m2x9p5q7w3r6t8",
      session: "c6a2k.live-shell",
      mode: "viewer",
      passcodeRequired: true,
      expiresAt,
    });
    mounted = renderWithProviders(<TokimekiWorkspacePage />, {
      initialEntries: ["/tokimeki#import=k8m2x9p5q7w3r6t8"],
    });
    await flushAsyncRender();
    await flushAsyncRender();

    expect(mounted.container.textContent).toContain("c6a2k.live-shell");
    expect(mounted.container.textContent).toContain("Passcode required");
    expect(mounted.container.textContent).toMatch(/1[78]h/);
  });

  it("Demo 模式下支持通过协议对话框派生子 shell session", async () => {
    mockAuthAndApis({ signedIn: false });
    mounted = renderWithProviders(<TokimekiWorkspacePage />, {
      initialEntries: ["/tokimeki"],
    });
    await flushAsyncRender();

    const demoBtn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Load interactive demo"]',
    );
    act(() => {
      demoBtn?.click();
    });
    await flushAsyncRender();

    const newShellBtn = mounted.container.querySelector<HTMLButtonElement>(
      'button[aria-label="New Shell"]',
    );
    act(() => {
      newShellBtn?.click();
    });
    await flushAsyncRender();

    const submitBtn = Array.from(mounted.container.querySelectorAll("button")).find((btn) =>
      /Spawn & attach/i.test(btn.textContent ?? ""),
    );
    act(() => {
      submitBtn?.click();
    });
    await flushAsyncRender();

    expect(mounted.container.textContent).toContain("Spawned sibling shell session");
    expect(mounted.container.textContent).toContain("zsh · child-2");
  });
});
