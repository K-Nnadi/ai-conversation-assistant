import { describe, expect, test } from "bun:test";
import {
  describeApiFailure,
  isNetworkFailure,
  LOCAL_API_UNREACHABLE,
} from "./api-errors";

describe("mobile API errors", () => {
  test("explains that the local API cannot be reached", () => {
    const error = new TypeError("Failed to fetch");
    expect(isNetworkFailure(error)).toBe(true);
    expect(describeApiFailure(error)).toBe(LOCAL_API_UNREACHABLE);
    expect(describeApiFailure(error)).toContain("LAN cannot reach this API");
  });

  test("keeps a loopback sign-in rejection visible", () => {
    expect(
      describeApiFailure(
        new Error("Development sign-in is available only from this machine."),
      ),
    ).toBe("Development sign-in is available only from this machine.");
  });

  test("asks the user to sign in again after an unauthorized response", () => {
    expect(describeApiFailure(new Error("Unauthorized"))).toContain(
      "Sign in again on this machine",
    );
  });
});
