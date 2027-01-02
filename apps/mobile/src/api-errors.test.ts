import { describe, expect, test } from "bun:test";
import {
  API_KEY_REJECTED_MESSAGE,
  describeApiFailure,
  isNetworkFailure,
  LOCAL_API_UNREACHABLE,
  sanitizeProviderError,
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

  test("replaces provider errors that contain a key, even when masked", () => {
    const leaked =
      "Incorrect API key provided: sk-local******************-key. You can find your API key at https://platform.openai.com/account/api-keys.";
    expect(sanitizeProviderError(leaked)).toBe(API_KEY_REJECTED_MESSAGE);
    expect(sanitizeProviderError(leaked)).not.toContain("sk-");
    expect(describeApiFailure(new Error(leaked))).toBe(API_KEY_REJECTED_MESSAGE);
    expect(describeApiFailure(new Error("invalid api key sk_secret_answer_key"))).toBe(
      API_KEY_REJECTED_MESSAGE,
    );
  });

  test("keeps error text that does not contain a key", () => {
    expect(
      sanitizeProviderError(
        "An OpenAI API key is required to generate replies. Add one in settings or set OPENAI_API_KEY.",
      ),
    ).toBe(
      "An OpenAI API key is required to generate replies. Add one in settings or set OPENAI_API_KEY.",
    );
    expect(sanitizeProviderError("OpenAI streaming connection failed")).toBe(
      "OpenAI streaming connection failed",
    );
  });
});
