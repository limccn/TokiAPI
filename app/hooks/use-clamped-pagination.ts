// 共享客户端分页 hook（Phase 3C）：封装页码状态与列表缩小时的渲染期安全回写，
// 消除 meki-sessions.tsx 与 meki-tokens.tsx 的重复 clamp 逻辑。
import { useState } from "react";
import { paginate } from "@/modules/tokimeki/lib/console-list";

export interface ClampedPaginationResult<T> {
  page: number;
  setPage: (next: number) => void;
  pageItems: readonly T[];
}

export function useClampedPagination<T>(items: readonly T[]): ClampedPaginationResult<T> {
  const [page, setPage] = useState(0);
  const { pageItems, safePage } = paginate(items, page);
  // paginate() clamps only the rendered slice; sync state so later list growth
  // cannot resurrect an out-of-range page (render-time adjustment).
  if (safePage !== page) {
    setPage(safePage);
  }
  return { page: safePage, setPage, pageItems };
}
