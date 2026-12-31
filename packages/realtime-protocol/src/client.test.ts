import { describe, expect, test } from "bun:test";
import { authMessageSchema, clientRealtimeMessageSchema } from "./client";

describe("client realtime messages", () => {
  test("accepts an audio uplink frame", () => {
    const parsed = clientRealtimeMessageSchema.parse({
      type: "audio",
      sequence: 1,
      payload: "AAAA",
    });
    expect(parsed.type).toBe("audio");
  });

  test("accepts a resume cursor", () => {
    const parsed = clientRealtimeMessageSchema.parse({
      type: "resume",
      lastAcknowledgedSequence: 4,
    });
    expect(parsed.type).toBe("resume");
  });

  test("accepts a first-message auth token and keeps it off later frames", () => {
    const parsed = authMessageSchema.parse({
      type: "auth",
      token: "dev-token",
    });
    expect(parsed.token).toBe("dev-token");
    expect(() =>
      clientRealtimeMessageSchema.parse({
        type: "auth",
        token: "dev-token",
      }),
    ).toThrow();
  });
});
