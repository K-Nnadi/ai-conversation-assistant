import { describe, expect, test } from "bun:test";
import { clientRealtimeMessageSchema } from "./client";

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
});
