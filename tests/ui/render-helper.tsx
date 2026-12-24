// 轻量 React + jsdom 渲染辅助（Phase 3A / D3：复用已有 jsdom 与 react-dom/client，零新增依赖）。
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

export interface MountedView {
  container: HTMLDivElement;
  unmount: () => void;
}

export function installDomShims(): void {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  if (typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {
          return false;
        },
      }),
    });
  }
}

export function renderWithProviders(
  element: ReactElement,
  options?: { initialEntries?: string[] },
): MountedView {
  installDomShims();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  let root: Root | null = null;
  act(() => {
    root = createRoot(container);
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={options?.initialEntries ?? ["/"]}>{element}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root?.unmount();
      });
      queryClient.clear();
      container.remove();
    },
  };
}

export async function flushAsyncRender(ticks = 4): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
