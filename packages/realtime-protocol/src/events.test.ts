import { describe, expect, test } from "bun:test";
import {
  eventsAfterCursor,
  sessionEventEnvelopeSchema,
  shouldPersistEvent,
} from "./events";

const started = {
  sessionId: "sess_1",
  eventId: "evt_1",
  sequence: 1,
  serverTimestamp: "2026-12-30T01:00:00.000Z",
  payload: {
    type: "session.started" as const,
    mode: "technical_qa" as const,
    status: "capturing" as const,
  },
};

describe("session event envelope", () => {
  test("accepts a durable started event", () => {
    const parsed = sessionEventEnvelopeSchema.parse(started);
    expect(parsed.sequence).toBe(1);
    expect(shouldPersistEvent(parsed.payload.type)).toBe(true);
  });

  test("treats partial transcripts as interim", () => {
    expect(shouldPersistEvent("transcript.partial")).toBe(false);
    expect(shouldPersistEvent("transcript.final")).toBe(true);
  });

  test("rejects a non-positive sequence", () => {
    expect(() =>
      sessionEventEnvelopeSchema.parse({ ...started, sequence: 0 }),
    ).toThrow();
  });
});

describe("resume cursor", () => {
  test("replays only events after the last acknowledged sequence", () => {
    const events = [
      { sequence: 1 },
      { sequence: 2 },
      { sequence: 3 },
    ];
    expect(eventsAfterCursor(events, 1).map((event) => event.sequence)).toEqual([
      2, 3,
    ]);
  });
});
