import { describe, expect, test } from "bun:test";
import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import {
  applySessionEvent,
  applySessionEvents,
  emptyLiveState,
  showAnswerStyle,
} from "./live-state";

function envelope(
  sequence: number,
  payload: SessionEventEnvelope["payload"],
  eventId = `evt_${sequence}`,
): SessionEventEnvelope {
  return {
    sessionId: 1,
    eventId,
    sequence,
    serverTimestamp: "2026-12-31T00:00:00.000Z",
    payload,
  };
}

describe("companion live state", () => {
  test("renders question, streamed answer, transcript, and translation", () => {
    const state = applySessionEvents(emptyLiveState, [
      envelope(1, {
        type: "session.started",
        mode: "technical_qa",
        status: "capturing",
      }),
      envelope(2, {
        type: "transcript.final",
        segmentId: "seg_1",
        text: "How do you handle retries?",
        startedAtMs: 0,
        endedAtMs: 800,
      }),
      envelope(3, {
        type: "translation.final",
        segmentId: "seg_1",
        sourceLanguage: "en",
        targetLanguage: "fr",
        text: "Comment gérez-vous les nouvelles tentatives ?",
        uncertain: false,
      }),
      envelope(4, {
        type: "question.detected",
        questionId: "q1",
        text: "How do you handle retries?",
        confidence: 0.9,
        manual: false,
      }),
      envelope(5, {
        type: "answer.started",
        answerId: "a1",
        questionId: "q1",
      }),
      envelope(6, {
        type: "answer.delta",
        answerId: "a1",
        delta: "Start with ",
      }),
      envelope(7, {
        type: "answer.completed",
        answerId: "a1",
        text: "Start with the tradeoff.",
      }),
    ]);

    expect(state.desktopStatus).toBe("capturing");
    expect(state.question?.text).toBe("How do you handle retries?");
    expect(state.answer.text).toBe("Start with the tradeoff.");
    expect(state.lines[0]?.text).toBe("How do you handle retries?");
    expect(state.translations[0]?.text).toContain("tentatives");
  });

  test("ignores replayed events so answers are not duplicated", () => {
    const first = applySessionEvents(emptyLiveState, [
      envelope(1, {
        type: "answer.started",
        answerId: "a1",
        questionId: "q1",
      }),
      envelope(2, {
        type: "answer.delta",
        answerId: "a1",
        delta: "Keep the timeout bounded.",
      }),
      envelope(3, {
        type: "answer.completed",
        answerId: "a1",
        text: "Keep the timeout bounded.",
      }),
    ]);
    const replayed = applySessionEvent(
      first,
      envelope(2, {
        type: "answer.delta",
        answerId: "a1",
        delta: "Keep the timeout bounded.",
      }),
    );
    const completedAgain = applySessionEvent(
      replayed,
      envelope(
        3,
        {
          type: "answer.completed",
          answerId: "a1",
          text: "Keep the timeout bounded.",
        },
        "evt_3",
      ),
    );

    expect(completedAgain.answer.draft).toBe("Keep the timeout bounded.");
    expect(completedAgain.answer.text).toBe("Keep the timeout bounded.");
    expect(completedAgain.lastSequence).toBe(3);
  });

  test("keeps spoken lines and pairs a question with its answer", () => {
    const state = applySessionEvents(emptyLiveState, [
      envelope(1, {
        type: "transcript.final",
        segmentId: "seg_1",
        text: "How do you handle retries?",
        startedAtMs: 0,
        endedAtMs: 400,
      }),
      envelope(2, {
        type: "question.detected",
        questionId: "q1",
        text: "How do you handle retries?",
        confidence: 0.9,
        manual: false,
      }),
      envelope(3, {
        type: "answer.started",
        answerId: "a1",
        questionId: "q1",
        answerStyle: "talking_points",
      }),
      envelope(4, {
        type: "answer.completed",
        answerId: "a1",
        questionId: "q1",
        text: "- Retry with backoff.",
        answerStyle: "talking_points",
      }),
    ]);
    expect(state.lines).toHaveLength(1);
    expect(state.questions[0]?.text).toBe("How do you handle retries?");
    expect(state.answers[0]?.text).toBe("- Retry with backoff.");
  });

  test("keeps a full-response answer in the style the desktop generated", () => {
    const state = applySessionEvents(emptyLiveState, [
      envelope(1, {
        type: "answer.started",
        answerId: "a1",
        questionId: "q1",
        answerStyle: "full_response",
      }),
      envelope(2, {
        type: "answer.completed",
        answerId: "a1",
        text: "Start with the tradeoff, then name the timeout.",
        answerStyle: "full_response",
      }),
    ]);
    expect(state.answer.answerStyle).toBe("full_response");
    expect(state.answer.text).toBe(
      "Start with the tradeoff, then name the timeout.",
    );
  });

  test("switching style restores a saved version for the current question", () => {
    const talking = applySessionEvents(emptyLiveState, [
      envelope(1, {
        type: "question.detected",
        questionId: "q1",
        text: "How do you handle retries?",
        confidence: 0.9,
        manual: false,
      }),
      envelope(2, {
        type: "answer.started",
        answerId: "a1",
        questionId: "q1",
        answerStyle: "talking_points",
      }),
      envelope(3, {
        type: "answer.completed",
        answerId: "a1",
        questionId: "q1",
        text: "- Start with the tradeoff.",
        answerStyle: "talking_points",
      }),
    ]);
    const full = applySessionEvents(showAnswerStyle(talking, "full_response"), [
      envelope(4, {
        type: "answer.started",
        answerId: "a2",
        questionId: "q1",
        answerStyle: "full_response",
      }),
      envelope(5, {
        type: "answer.completed",
        answerId: "a2",
        questionId: "q1",
        text: "I start with the tradeoff, then keep the timeout bounded.",
        answerStyle: "full_response",
      }),
    ]);
    const restored = showAnswerStyle(full, "talking_points");
    expect(restored.answer.answerStyle).toBe("talking_points");
    expect(restored.answer.text).toBe("- Start with the tradeoff.");
    expect(restored.question?.text).toBe("How do you handle retries?");
  });

  test("hides key material from a live provider error", () => {
    const state = applySessionEvent(
      emptyLiveState,
      envelope(1, {
        type: "session.error",
        code: "transcription_error",
        message:
          "Incorrect API key provided: sk-local******************-key. You can find your API key at https://platform.openai.com/account/api-keys.",
      }),
    );
    expect(state.error).toBe("The API key was rejected.");
    expect(state.error).not.toContain("sk-");
  });
});
