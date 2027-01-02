import { describe, expect, test } from "bun:test";
import {
  connectionLabel,
  emptyTranscriptCopy,
  liveDesktopStatusLabel,
  PHONE_NOT_LISTENING,
} from "./companion-copy";

describe("companion copy", () => {
  test("never says the phone is listening", () => {
    expect(PHONE_NOT_LISTENING.toLowerCase()).toContain("not listening");
    expect(liveDesktopStatusLabel("connected", "capturing")).toContain(
      "This phone is not listening",
    );
    expect(emptyTranscriptCopy("connected", "capturing")).not.toMatch(/listening/i);
    expect(connectionLabel("offline")).toContain("Cannot reach the local API");
  });

  test("does not treat a disconnected companion as live desktop capture", () => {
    expect(liveDesktopStatusLabel("offline", "capturing")).toContain("stale");
    expect(liveDesktopStatusLabel("connecting", "unknown")).toContain("unknown");
  });
});
