import { afterEach, describe, expect, test } from "bun:test";
import { loadAnswerStyle, saveAnswerStyle } from "./answer-style";

const original = globalThis.localStorage;

afterEach(() => {
  if (original) {
    globalThis.localStorage = original;
  }
});

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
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
}

describe("answer style persistence", () => {
  test("defaults to talking points", () => {
    globalThis.localStorage = memoryStorage();
    expect(loadAnswerStyle()).toBe("talking_points");
  });

  test("keeps a full-response choice across reloads", () => {
    globalThis.localStorage = memoryStorage();
    saveAnswerStyle("full_response");
    expect(loadAnswerStyle()).toBe("full_response");
  });
});
