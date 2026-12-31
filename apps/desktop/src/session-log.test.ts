import { describe, expect, test } from "bun:test";
import {
  inspectIncomingSessionMessage,
  redactRawPreview,
  summarizeEnvelope,
} from "./session-log";

const started = {
  sessionId: 1,
  eventId: "evt_1",
  sequence: 1,
  serverTimestamp: "2026-12-31T00:00:00.000Z",
  payload: {
    type: "session.started",
    mode: "meeting",
    status: "capturing",
  },
};

describe("incoming session message inspection", () => {
  test("accepts a numeric session event envelope", () => {
    const inspection = inspectIncomingSessionMessage(JSON.stringify(started));
    expect(inspection.ok).toBe(true);
    if (inspection.ok) {
      expect(inspection.event.sessionId).toBe(1);
      expect(inspection.event.payload.type).toBe("session.started");
    }
  });

  test("reports JSON parse failures without echoing secrets", () => {
    const inspection = inspectIncomingSessionMessage(
      '{"token":"super-secret-token","payload":"aaaa',
    );
    expect(inspection.ok).toBe(false);
    if (!inspection.ok) {
      expect(inspection.kind).toBe("json");
      expect(String(inspection.details.rawPreview)).not.toContain(
        "super-secret-token",
      );
      expect(String(inspection.details.rawPreview)).toContain("[encrypted]");
    }
  });

  test("reports schema failures with sessionId type, sequence, and payload type", () => {
    const inspection = inspectIncomingSessionMessage(
      JSON.stringify({
        ...started,
        sessionId: "1",
        sequence: 0,
        payload: {
          type: "transcript.final",
          segmentId: "seg-live",
          text: "do not log this transcript",
          startedAtMs: "900",
        },
      }),
    );
    expect(inspection.ok).toBe(false);
    if (!inspection.ok) {
      expect(inspection.kind).toBe("schema");
      expect(inspection.details.envelope).toEqual({
        sessionId: { value: "1", valueType: "string" },
        sequence: { value: 0, valueType: "number" },
        eventId: "evt_1",
        payloadType: { value: "transcript.final", valueType: "string" },
        keys: [
          "sessionId",
          "eventId",
          "sequence",
          "serverTimestamp",
          "payload",
        ],
      });
      const serialized = JSON.stringify(inspection.details);
      expect(serialized).toContain("startedAtMs");
      expect(serialized).not.toContain("do not log this transcript");
    }
  });

  test("summarizes a realtime sequence 0 error envelope", () => {
    expect(
      summarizeEnvelope({
        sessionId: 3,
        eventId: "realtime-error",
        sequence: 0,
        serverTimestamp: "2026-12-31T00:00:00.000Z",
        payload: {
          type: "session.error",
          code: "invalid_realtime_message",
          message: "The realtime message could not be processed.",
        },
      }),
    ).toEqual({
      sessionId: { value: 3, valueType: "number" },
      sequence: { value: 0, valueType: "number" },
      eventId: "realtime-error",
      payloadType: { value: "session.error", valueType: "string" },
      keys: [
        "sessionId",
        "eventId",
        "sequence",
        "serverTimestamp",
        "payload",
      ],
    });
  });
});

describe("raw websocket preview redaction", () => {
  test("redacts tokens, transcript text, and long audio payloads", () => {
    const preview = redactRawPreview(
      JSON.stringify({
        token: "abc123",
        payload: "A".repeat(80),
        text: "spoken words",
      }),
    );
    expect(preview).toContain("[encrypted]");
    expect(preview).toContain("[redacted audio]");
    expect(preview).toContain("[redacted text]");
    expect(preview).not.toContain("abc123");
    expect(preview).not.toContain("spoken words");
    expect(preview).not.toContain("A".repeat(80));
  });

  test("shows raw tokens only when NETWORK_DETAILS=raw", () => {
    const previous = process.env.NETWORK_DETAILS;
    process.env.NETWORK_DETAILS = "raw";
    try {
      const preview = redactRawPreview(
        JSON.stringify({
          token: "abc123",
          payload: "A".repeat(80),
          text: "spoken words",
        }),
      );
      expect(preview).toContain("abc123");
      expect(preview).toContain("[redacted audio]");
      expect(preview).toContain("[redacted text]");
      expect(preview).not.toContain("spoken words");
    } finally {
      if (previous === undefined) {
        delete process.env.NETWORK_DETAILS;
      } else {
        process.env.NETWORK_DETAILS = previous;
      }
    }
  });
});
