import { describe, expect, test } from "bun:test";
import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import {
  applySessionEvent,
  emptyTranscriptState,
  showAnswerStyle,
  transcriptAnswerForQuestion,
} from "./transcript";

function event(
  sequence: number,
  payload: SessionEventEnvelope["payload"],
): SessionEventEnvelope {
  return {
    sessionId: 1,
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

  test("streams answer deltas and replaces the draft when the reply completes", () => {
    const detected = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "question.detected",
        questionId: "q_1",
        text: "How do you handle retries?",
        confidence: 0.9,
        manual: false,
      }),
    );
    expect(detected.question?.text).toBe("How do you handle retries?");

    const started = applySessionEvent(
      detected,
      event(2, {
        type: "answer.started",
        answerId: "a_1",
        questionId: "q_1",
      }),
    );
    expect(started.answer.streaming).toBe(true);

    const firstDelta = applySessionEvent(
      started,
      event(3, {
        type: "answer.delta",
        answerId: "a_1",
        delta: "Start with ",
      }),
    );
    const secondDelta = applySessionEvent(
      firstDelta,
      event(4, {
        type: "answer.delta",
        answerId: "a_1",
        delta: "the tradeoff.",
      }),
    );
    expect(secondDelta.answer.draft).toBe("Start with the tradeoff.");

    const completed = applySessionEvent(
      secondDelta,
      event(5, {
        type: "answer.completed",
        answerId: "a_1",
        text: "Start with the tradeoff, then the timeout.",
      }),
    );
    expect(completed.answer.streaming).toBe(false);
    expect(completed.answer.text).toBe("Start with the tradeoff, then the timeout.");
    expect(completed.answer.draft).toBe("Start with the tradeoff, then the timeout.");
  });

  test("keeps the generated answer style for display", () => {
    const started = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "answer.started",
        answerId: "a_1",
        questionId: "q_1",
        answerStyle: "full_response",
      }),
    );
    expect(started.answer.answerStyle).toBe("full_response");

    const completed = applySessionEvent(
      started,
      event(2, {
        type: "answer.completed",
        answerId: "a_1",
        text: "Start with the tradeoff, then name the timeout.",
        answerStyle: "full_response",
      }),
    );
    expect(completed.answer.answerStyle).toBe("full_response");
  });

  test("keeps both styles for the current question and restores the saved version", () => {
    const detected = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "question.detected",
        questionId: "q_1",
        text: "How do you handle retries?",
        confidence: 0.9,
        manual: false,
      }),
    );
    const talking = applySessionEvent(
      applySessionEvent(
        detected,
        event(2, {
          type: "answer.started",
          answerId: "a_1",
          questionId: "q_1",
          answerStyle: "talking_points",
        }),
      ),
      event(3, {
        type: "answer.completed",
        answerId: "a_1",
        questionId: "q_1",
        text: "- Start with the tradeoff.",
        answerStyle: "talking_points",
      }),
    );
    const switched = showAnswerStyle(talking, "full_response");
    expect(switched.answer.answerStyle).toBe("full_response");
    expect(switched.answer.text).toBe("");
    expect(switched.answer.versions.talking_points?.text).toBe(
      "- Start with the tradeoff.",
    );

    const full = applySessionEvent(
      applySessionEvent(
        switched,
        event(4, {
          type: "answer.started",
          answerId: "a_2",
          questionId: "q_1",
          answerStyle: "full_response",
        }),
      ),
      event(5, {
        type: "answer.completed",
        answerId: "a_2",
        questionId: "q_1",
        text: "I start with the tradeoff, then keep the timeout bounded.",
        answerStyle: "full_response",
      }),
    );
    expect(full.answer.versions.talking_points?.text).toBe(
      "- Start with the tradeoff.",
    );
    expect(full.answer.versions.full_response?.text).toContain("timeout bounded");

    const restored = showAnswerStyle(full, "talking_points");
    expect(restored.answer.answerStyle).toBe("talking_points");
    expect(restored.answer.text).toBe("- Start with the tradeoff.");
    expect(restored.question?.text).toBe("How do you handle retries?");
  });

  test("keeps spoken lines and pairs each question with its answer", () => {
    const spoken = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "transcript.final",
        segmentId: "seg_1",
        text: "Your application automatically scales from five instances to one hundred instances during peak traffic. Instead of improving performance, the application becomes slower. Why?",
        startedAtMs: 0,
        endedAtMs: 800,
      }),
    );
    const detected = applySessionEvent(
      spoken,
      event(2, {
        type: "question.detected",
        questionId: "q_1",
        text: "Your application automatically scales from five instances to one hundred instances during peak traffic. Instead of improving performance, the application becomes slower. Why?",
        confidence: 0.9,
        manual: false,
      }),
    );
    const answered = applySessionEvent(
      applySessionEvent(
        detected,
        event(3, {
          type: "answer.started",
          answerId: "a_1",
          questionId: "q_1",
          answerStyle: "talking_points",
        }),
      ),
      event(4, {
        type: "answer.completed",
        answerId: "a_1",
        questionId: "q_1",
        text: "- Connection pools saturate.\n- Lock contention rises.",
        answerStyle: "talking_points",
      }),
    );
    expect(answered.lines).toHaveLength(1);
    expect(answered.questions).toHaveLength(1);
    const first = transcriptAnswerForQuestion(
      "q_1",
      answered.answers,
      answered.question?.questionId ?? null,
      "talking_points",
    );
    expect(first?.text).toContain("Connection pools saturate");
    expect(first?.answerStyle).toBe("talking_points");

    const nextQuestion = applySessionEvent(
      answered,
      event(5, {
        type: "question.detected",
        questionId: "q_2",
        text: "How would you prevent duplicate jobs?",
        confidence: 0.9,
        manual: false,
      }),
    );
    const full = applySessionEvent(
      applySessionEvent(
        nextQuestion,
        event(6, {
          type: "answer.started",
          answerId: "a_2",
          questionId: "q_2",
          answerStyle: "full_response",
        }),
      ),
      event(7, {
        type: "answer.completed",
        answerId: "a_2",
        questionId: "q_2",
        text: "I would use an idempotency key and a unique database constraint.",
        answerStyle: "full_response",
      }),
    );
    expect(full.lines[0]?.text).toContain("five instances");
    expect(full.questions.map((question) => question.questionId)).toEqual(["q_1", "q_2"]);
    expect(
      transcriptAnswerForQuestion("q_1", full.answers, "q_2", "full_response")?.text,
    ).toContain("Lock contention rises");
    expect(
      transcriptAnswerForQuestion("q_2", full.answers, "q_2", "full_response")?.answerStyle,
    ).toBe("full_response");
  });

  test("shows each answer source once", () => {
    const completed = applySessionEvent(
      emptyTranscriptState,
      event(1, {
        type: "answer.completed",
        answerId: "a_1",
        text: "- Script Assist.\n- Brunel.",
        sources: [
          {
            sourceId: 1,
            title: "kenneth-nnadi-career-knowledge-base.md",
            url: null,
            excerpt: "one",
          },
          {
            sourceId: 1,
            title: "kenneth-nnadi-career-knowledge-base.md",
            url: null,
            excerpt: "two",
          },
          {
            sourceId: 2,
            title: "Kenneth_Nnadi_Finance_CV.pdf",
            url: null,
            excerpt: "three",
          },
          {
            sourceId: 2,
            title: "Kenneth_Nnadi_Finance_CV.pdf",
            url: null,
            excerpt: "four",
          },
        ],
      }),
    );
    expect(completed.answer.sources.map((source) => source.title)).toEqual([
      "kenneth-nnadi-career-knowledge-base.md",
      "Kenneth_Nnadi_Finance_CV.pdf",
    ]);
  });
});
