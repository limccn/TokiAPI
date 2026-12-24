// Vitest jsdom 配置：专跑前端 React 组件测试（tests/ui/**/*.ui.test.tsx），
// 与 Miniflare Workers pool（vitest.config.ts）隔离，零新增第三方测试库依赖（Phase 3A / D3）。
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./app", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/ui/**/*.ui.test.tsx"],
  },
});
