export const HISTORY_PAGE_SIZE = 5;

export function formatSessionWhen(
  endedAt: string | null | undefined,
  startedAt?: string | null,
): string {
  const iso = endedAt || startedAt;
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 16).replace("T", " ");
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

export function historyPage<T>(
  items: readonly T[],
  page: number,
  pageSize: number = HISTORY_PAGE_SIZE,
): {
  page: number;
  pageCount: number;
  start: number;
  end: number;
  items: T[];
} {
  const size = Math.max(1, pageSize);
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const offset = safePage * size;
  const slice = items.slice(offset, offset + size);
  return {
    page: safePage,
    pageCount,
    start: items.length === 0 ? 0 : offset + 1,
    end: offset + slice.length,
    items: slice,
  };
}
