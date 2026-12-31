import { describe, expect, test } from "bun:test";
import {
  ENCRYPTED_PLACEHOLDER,
  parseNetworkDetailsMode,
  readNetworkDetailsMode,
  redactNetworkUrl,
} from "./network-details";

describe("network details display", () => {
  test("defaults to redacted and only raw turns secrets on", () => {
    expect(parseNetworkDetailsMode(undefined)).toBe("redacted");
    expect(parseNetworkDetailsMode("")).toBe("redacted");
    expect(parseNetworkDetailsMode("encrypted")).toBe("redacted");
    expect(parseNetworkDetailsMode("RAW")).toBe("raw");
    expect(readNetworkDetailsMode({})).toBe("redacted");
    expect(readNetworkDetailsMode({ NETWORK_DETAILS: "raw" })).toBe("raw");
  });

  test("masks token query values unless raw display is requested", () => {
    const url = "ws://127.0.0.1:3001/v1/realtime?token=secret-token&sessionId=7";
    expect(redactNetworkUrl(url)).toBe(
      `ws://127.0.0.1:3001/v1/realtime?token=${ENCRYPTED_PLACEHOLDER}&sessionId=7`,
    );
    expect(redactNetworkUrl(url, "raw")).toBe(url);
  });
});
