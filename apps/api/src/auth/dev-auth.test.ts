import { describe, expect, test } from "bun:test";
import { assertLocalApiConfig, loadConfig } from "../config";
import { issueDevToken, verifyDevToken } from "./dev-auth";
import {
  DEFAULT_DEV_AUTH_SECRET,
  assertSafeDevAuthSecret,
  isUnsafeDevAuthSecret,
} from "./dev-auth-secret";
import { firebaseCredentialsConfigured } from "./firebase-config";
import { isLoopbackAddress, isLoopbackHost } from "./loopback";

describe("development auth", () => {
  test("issues and verifies a token", () => {
    const token = issueDevToken(
      { id: "dev-user", displayName: "Developer" },
      "secret",
    );
    expect(verifyDevToken(token, "secret").id).toBe("dev-user");
  });

  test("rejects a tampered token", () => {
    const token = issueDevToken(
      { id: "dev-user", displayName: "Developer" },
      "secret",
    );
    expect(() => verifyDevToken(`${token}x`, "secret")).toThrow();
  });

  test("refuses to mint or verify tokens with a missing or default secret", () => {
    expect(isUnsafeDevAuthSecret("")).toBe(true);
    expect(isUnsafeDevAuthSecret(DEFAULT_DEV_AUTH_SECRET)).toBe(true);
    expect(() => assertSafeDevAuthSecret(undefined)).toThrow("DEV_AUTH_SECRET");
    expect(() =>
      issueDevToken({ id: "dev-user", displayName: "Developer" }, ""),
    ).toThrow("DEV_AUTH_SECRET");
    expect(() =>
      issueDevToken(
        { id: "dev-user", displayName: "Developer" },
        DEFAULT_DEV_AUTH_SECRET,
      ),
    ).toThrow("DEV_AUTH_SECRET");
  });

  test("reports Firebase as unconfigured when credentials are missing", () => {
    expect(firebaseCredentialsConfigured({})).toBe(false);
    expect(
      firebaseCredentialsConfigured({
        FIREBASE_PROJECT_ID: "demo",
      }),
    ).toBe(false);
  });
});

describe("local API bind and loopback", () => {
  test("treats loopback addresses as local", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("192.168.1.20")).toBe(false);
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
  });

  test("refuses a non-loopback bind and an unsafe secret", () => {
    expect(() =>
      assertLocalApiConfig(
        loadConfig({
          HOST: "0.0.0.0",
          DEV_AUTH_SECRET: "unique-local-secret",
        }),
      ),
    ).toThrow("local-only");
    expect(() =>
      assertLocalApiConfig(
        loadConfig({
          HOST: "127.0.0.1",
          DEV_AUTH_SECRET: DEFAULT_DEV_AUTH_SECRET,
        }),
      ),
    ).toThrow("DEV_AUTH_SECRET");
  });
});
