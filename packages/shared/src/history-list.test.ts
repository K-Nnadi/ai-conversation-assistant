import { describe, expect, test } from "bun:test";
import { formatSessionWhen, historyPage, HISTORY_PAGE_SIZE } from "./history-list";

describe("formatSessionWhen", () => {
  test("includes the local hour and minute", () => {
    const iso = "2026-12-31T19:28:00.000Z";
    const date = new Date(iso);
    const expected = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    expect(formatSessionWhen(iso)).toBe(`${expected} ${time}`);
    expect(formatSessionWhen(iso)).toMatch(/\d{2}:\d{2}$/);
  });

  test("falls back to startedAt and returns empty when both are missing", () => {
    expect(formatSessionWhen(null, "2026-12-31T08:05:00.000Z")).toMatch(
      /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
    );
    expect(formatSessionWhen(null, null)).toBe("");
  });
});

describe("historyPage", () => {
  test("returns one page of sessions and clamps past the last page", () => {
    const items = Array.from({ length: 20 }, (_, index) => index + 1);
    const first = historyPage(items, 0);
    expect(first.items).toHaveLength(HISTORY_PAGE_SIZE);
    expect(first.start).toBe(1);
    expect(first.end).toBe(HISTORY_PAGE_SIZE);
    expect(first.pageCount).toBe(4);

    const last = historyPage(items, 99);
    expect(last.page).toBe(3);
    expect(last.items).toEqual([16, 17, 18, 19, 20]);
    expect(last.start).toBe(16);
    expect(last.end).toBe(20);
  });
});
