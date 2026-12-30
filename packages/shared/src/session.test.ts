import { describe, expect, test } from "bun:test";
import {
  canTransitionSession,
  sessionConfigSchema,
  transitionSession,
} from "./session";

describe("session status transitions", () => {
  test("allows the live capture lifecycle", () => {
    expect(canTransitionSession("idle", "capturing")).toBe(true);
    expect(canTransitionSession("capturing", "paused")).toBe(true);
    expect(canTransitionSession("paused", "capturing")).toBe(true);
    expect(canTransitionSession("capturing", "ended")).toBe(true);
    expect(canTransitionSession("paused", "ended")).toBe(true);
    expect(canTransitionSession("ended", "idle")).toBe(true);
  });

  test("rejects capture starting from ended without returning to idle", () => {
    expect(canTransitionSession("ended", "capturing")).toBe(false);
    expect(() => transitionSession("idle", "paused")).toThrow(
      "Invalid session transition",
    );
  });
});

describe("session config", () => {
  test("requires explicit system-audio consent", () => {
    const parsed = sessionConfigSchema.parse({
      mode: "technical_qa",
      history: "discard",
      captureConsent: {
        systemAudio: true,
        microphone: false,
        acknowledgedAt: "2026-12-30T01:00:00.000Z",
      },
    });
    expect(parsed.mode).toBe("technical_qa");
    expect(parsed.translationMode).toBe("off");
  });

  test("rejects missing capture consent", () => {
    expect(() =>
      sessionConfigSchema.parse({
        mode: "meeting",
        history: "save",
      }),
    ).toThrow();
  });
});
