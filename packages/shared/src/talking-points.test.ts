import { describe, expect, test } from "bun:test";
import { talkingPointsFromAnswer } from "./talking-points";

describe("talking points", () => {
  test("splits a bullet list into glanceable points", () => {
    expect(
      talkingPointsFromAnswer(
        "- Use an idempotency key\n- Enforce a unique database constraint\n- Retry safely with backoff",
      ),
    ).toEqual([
      "Use an idempotency key",
      "Enforce a unique database constraint",
      "Retry safely with backoff",
    ]);
  });

  test("splits a short paragraph into sentences", () => {
    expect(
      talkingPointsFromAnswer("Start with the tradeoff. Then name the timeout."),
    ).toEqual(["Start with the tradeoff.", "Then name the timeout."]);
  });

  test("keeps one unfinished point while an answer is still streaming", () => {
    expect(talkingPointsFromAnswer("- Use an idempotency")).toEqual([
      "Use an idempotency",
    ]);
  });
});
