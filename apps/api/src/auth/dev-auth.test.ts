import { describe, expect, test } from "bun:test";
import { issueDevToken, verifyDevToken } from "./dev-auth";
import { firebaseCredentialsConfigured } from "./firebase-config";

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

  test("reports Firebase as unconfigured when credentials are missing", () => {
    expect(firebaseCredentialsConfigured({})).toBe(false);
    expect(
      firebaseCredentialsConfigured({
        FIREBASE_PROJECT_ID: "demo",
      }),
    ).toBe(false);
  });
});
