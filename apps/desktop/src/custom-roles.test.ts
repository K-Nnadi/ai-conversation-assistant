import { afterEach, describe, expect, test } from "bun:test";
import {
  customRolesForFamily,
  loadCustomInterviewRoles,
  saveCustomInterviewRole,
} from "./custom-roles";

const original = globalThis.localStorage;

afterEach(() => {
  if (original) {
    globalThis.localStorage = original;
  }
});

function memoryStorage() {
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
}

describe("custom interview roles", () => {
  test("saves a custom child role under its family", () => {
    memoryStorage();
    saveCustomInterviewRole("Healthcare", "ICU nurse");
    expect(customRolesForFamily("Healthcare")).toEqual(["ICU nurse"]);
    expect(loadCustomInterviewRoles()).toEqual([
      { family: "Healthcare", title: "ICU nurse" },
    ]);
  });

  test("does not save the same custom role twice", () => {
    memoryStorage();
    saveCustomInterviewRole("Education", "SEN teacher");
    saveCustomInterviewRole("Education", "SEN teacher");
    expect(customRolesForFamily("Education")).toEqual(["SEN teacher"]);
  });
});
