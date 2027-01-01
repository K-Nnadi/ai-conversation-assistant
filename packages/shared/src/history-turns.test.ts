import { describe, expect, test } from "bun:test";
import { pairHistoryTurns } from "./history-turns";

describe("history question and answer turns", () => {
  test("places each answer under its matching question", () => {
    const turns = pairHistoryTurns(
      [
        { questionId: "q1", text: "Tell me about yourself." },
        { questionId: "q2", text: "Why this role?" },
      ],
      [
        {
          answerId: "a2",
          questionId: "q2",
          text: "The role matches the work I want to do.",
        },
        {
          answerId: "a1",
          questionId: "q1",
          text: "I have five years of experience.",
        },
      ],
    );

    expect(turns.map((turn) => turn.question?.text)).toEqual([
      "Tell me about yourself.",
      "Why this role?",
    ]);
    expect(turns[0]?.answers.map((answer) => answer.answerId)).toEqual(["a1"]);
    expect(turns[1]?.answers.map((answer) => answer.answerId)).toEqual(["a2"]);
  });

  test("keeps a question with no answer and pairs leftover answers in order", () => {
    const turns = pairHistoryTurns(
      [
        { questionId: "q1", text: "First prompt" },
        { questionId: "q2", text: "Second prompt" },
      ],
      [{ answerId: "a1", questionId: null, text: "First reply" }],
    );

    expect(turns[0]?.answers.map((answer) => answer.text)).toEqual(["First reply"]);
    expect(turns[1]?.answers).toEqual([]);
  });
});
