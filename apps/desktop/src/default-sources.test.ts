import { describe, expect, test } from "bun:test";
import {
  DEFAULT_LIMIT_MESSAGE,
  initialStartSelection,
  normalizeDefaultSourceIds,
  pruneMissingSourceIds,
  toggleDefaultSource,
} from "./default-sources";

describe("default session resources", () => {
  test("keeps at most 3 default sources", () => {
    expect(normalizeDefaultSourceIds([1, 2, 3, 4])).toEqual([1, 2, 3]);
  });

  test("refuses a fourth default resource", () => {
    const next = toggleDefaultSource([1, 2, 3], 4);
    expect(next.ids).toEqual([1, 2, 3]);
    expect(next.error).toBe(DEFAULT_LIMIT_MESSAGE);
  });

  test("removes a default when it is toggled off", () => {
    expect(toggleDefaultSource([1, 2, 3], 2)).toEqual({
      ids: [1, 3],
      error: null,
    });
  });

  test("preselects defaults ahead of the current session sources", () => {
    expect(initialStartSelection([9, 2], [2, 3])).toEqual([2, 3, 9]);
  });

  test("drops default ids that are no longer in the library", () => {
    expect(pruneMissingSourceIds([1, 8, 3], [1, 3, 4])).toEqual([1, 3]);
  });
});
