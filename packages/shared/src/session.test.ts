import { describe, expect, test } from "bun:test";
import {
  canTransitionSession,
  generateSessionTitle,
  resolveSessionName,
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
  test("defaults recording off and allows a draft without capture consent", () => {
    const parsed = sessionConfigSchema.parse({
      mode: "technical_qa",
      history: "discard",
    });
    expect(parsed.mode).toBe("technical_qa");
    expect(parsed.translationMode).toBe("off");
    expect(parsed.recordAudio).toBe(false);
    expect(parsed.name).toBe("");
    expect(parsed.knowledgeSourceIds).toEqual([]);
    expect(parsed.interviewRole).toBe("");
    expect(parsed.interviewRoleFamily).toBe("");
    expect(parsed.answerStyle).toBe("talking_points");
    expect(parsed.captureConsent).toBeUndefined();
  });

  test("stores an interview role on the session config", () => {
    const parsed = sessionConfigSchema.parse({
      mode: "interview_practice",
      history: "save",
      interviewRole: "Registered nurse",
      interviewRoleFamily: "Healthcare",
    });
    expect(parsed.interviewRole).toBe("Registered nurse");
    expect(parsed.interviewRoleFamily).toBe("Healthcare");
  });

  test("accepts permitted live assistance and translation modes", () => {
    expect(
      sessionConfigSchema.parse({
        mode: "live_assistance",
        history: "save",
      }).mode,
    ).toBe("live_assistance");
    expect(
      sessionConfigSchema.parse({
        mode: "translation",
        history: "discard",
      }).mode,
    ).toBe("translation");
  });

  test("generates a title when the session name is blank", () => {
    expect(resolveSessionName("  ", "meeting", new Date("2026-12-31T00:00:00.000Z"))).toBe(
      generateSessionTitle("meeting", new Date("2026-12-31T00:00:00.000Z")),
    );
    expect(resolveSessionName("Payments interview", "technical_qa")).toBe(
      "Payments interview",
    );
  });
});
