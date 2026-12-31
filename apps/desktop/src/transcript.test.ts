import { describe, expect, test } from "bun:test";
import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import { applySessionEvent, emptyTranscriptState } from "./transcript";

function event(
  sequence: number,
  payload: SessionEventEnvelope["payload"],
): SessionEventEnvelope {
  return {
    sessionId: "sess_1",
    eventId: `evt_${sequence}`,
    sequence,
    serverTimestamp: "2026-12-31T00:00:00.000Z",
    payload,
  };
}

describe("transcript UI state", () => {
  test("shows interim text and replaces it with a final line", () => {
    const partial = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "transcript.partial",
        segmentId: "seg_1",
        text: "hello wor",
        startedAtMs: 0,
      }),
    );
    expect(partial.partial?.text).toBe("hello wor");

    const finalized = applySessionEvent(
      partial,
      event(2, {
        type: "transcript.final",
        segmentId: "seg_1",
        text: "hello world",
        startedAtMs: 0,
        endedAtMs: 800,
      }),
    );
    expect(finalized.partial).toBeNull();
    expect(finalized.lines).toEqual([
      { segmentId: "seg_1", text: "hello world", final: true },
    ]);
  });

  test("ignores duplicate or older sequences", () => {
    const first = applySessionEvent(
      emptyTranscriptState,
      event(2, {
        type: "transcript.final",
        segmentId: "seg_1",
        text: "kept",
        startedAtMs: 0,
      }),
    );
    const ignored = applySessionEvent(
      first,
      event(2, {
        type: "transcript.final",
        segmentId: "seg_2",
        text: "duplicate",
        startedAtMs: 0,
      }),
    );
    expect(ignored.lines).toHaveLength(1);
    expect(ignored.lines[0]?.text).toBe("kept");
  });

  test("surfaces provider errors", () => {
    const next = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "session.error",
        code: "transcription_unavailable",
        message: "No transcription provider is configured.",
      }),
    );
    expect(next.error).toContain("No transcription provider");
  });
});
