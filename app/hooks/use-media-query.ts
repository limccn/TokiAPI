// 响应式断点 hook：SSR 安全（客户端首帧用默认值，effect 后与实际视口同步）。
import { useEffect, useState } from "react";

/** 通用媒体查询 hook：SSR 安全（首帧 false，挂载后与 matchMedia 同步）。 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** 视口是否小于 Tailwind sm 断点（<640px，即手机端）。 */
export function useIsMobile(): boolean {
  return useMediaQuery("(max-width: 639px)");
}
