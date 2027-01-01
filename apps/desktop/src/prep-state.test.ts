import { afterEach, describe, expect, test } from "bun:test";
import { emptyPrepState, loadPrepState, savePrepState } from "./prep-state";

const original = globalThis.localStorage;

afterEach(() => {
  if (original) {
    globalThis.localStorage = original;
  }
});

describe("prep state defaults", () => {
  test("loads up to 3 default source ids", () => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;

    savePrepState({
      ...emptyPrepState,
      defaultSourceIds: [4, 5, 6, 7],
    });
    expect(loadPrepState().defaultSourceIds).toEqual([4, 5, 6]);
  });
});
