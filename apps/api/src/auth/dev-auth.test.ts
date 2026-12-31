import { describe, expect, test } from "bun:test";
import { issueDevToken, verifyDevToken } from "./dev-auth";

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
});
