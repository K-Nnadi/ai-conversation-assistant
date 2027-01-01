import { describe, expect, test } from "bun:test";
import {
  DEFAULT_ANSWER_STYLE,
  answerCardTitle,
  answerStyleSchema,
  parseAnswerStyle,
} from "./answer-style";

describe("answer style", () => {
  test("accepts talking points and a full written response", () => {
    expect(answerStyleSchema.parse("talking_points")).toBe("talking_points");
    expect(answerStyleSchema.parse("full_response")).toBe("full_response");
  });

  test("falls back to talking points for an unknown value", () => {
    expect(parseAnswerStyle("bullets")).toBe(DEFAULT_ANSWER_STYLE);
    expect(parseAnswerStyle(undefined)).toBe("talking_points");
  });

  test("names the live answer card for each style", () => {
    expect(answerCardTitle("talking_points")).toBe("Suggested talking points");
    expect(answerCardTitle("full_response")).toBe("Full response");
  });
});
