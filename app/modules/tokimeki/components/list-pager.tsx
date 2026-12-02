// Client-side pager under the /meki card grids.
// Mirrors the /users invite-codes pager: "Showing a–b of N" + Prev/Next,
// rendered only when the filtered total exceeds one page.
import { Button } from "@/components/ui/button";

export interface ListPagerProps {
  /** 0-based page index from the page state. */
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  /** Accessible name for the pagination landmark (e.g. "Sessions pagination"). */
  readonly label?: string;
  readonly onPageChange: (page: number) => void;
}

export function ListPager({
  page,
  pageSize,
  total,
  label = "Pagination",
  onPageChange,
}: ListPagerProps) {
  const size = Math.max(1, Math.floor(pageSize));
  if (total <= size) {
    return null;
  }
  const maxPage = Math.max(0, Math.ceil(total / size) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const start = safePage * size + 1;
  const end = Math.min(total, (safePage + 1) * size);

  return (
    <nav
      aria-label={label}
      className="mt-4 flex flex-wrap items-center justify-between gap-2"
    >
      <span className="text-sm text-muted-foreground" aria-live="polite">
        Showing {start}–{end} of {total}
      </span>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={safePage === 0}
          onClick={() => onPageChange(safePage - 1)}
        >
          Prev
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={safePage >= maxPage}
          onClick={() => onPageChange(safePage + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  );
}
