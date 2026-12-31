import { describe, expect, test } from "bun:test";
import { detectQuestion } from "./question-detector";

describe("question detection", () => {
  test("detects explicit questions", () => {
    expect(
      detectQuestion("What is your experience with distributed systems?").detected,
    ).toBe(true);
    expect(detectQuestion("Can you walk me through the architecture?").detected).toBe(
      true,
    );
  });

  test("detects interrogatives and spoken prompts without a question mark", () => {
    expect(detectQuestion("How would you design a rate limiter").detected).toBe(true);
    expect(detectQuestion("Tell me about a challenging project.").detected).toBe(true);
    expect(detectQuestion("Please explain how the cache is invalidated.").detected).toBe(
      true,
    );
  });

  test("does not treat ordinary statements as questions", () => {
    expect(detectQuestion("The service is deployed on Friday.").detected).toBe(false);
    expect(detectQuestion("Thanks, that makes sense.").detected).toBe(false);
    expect(detectQuestion("We shipped the billing change yesterday.").detected).toBe(
      false,
    );
    expect(detectQuestion("final words").detected).toBe(false);
  });

  test("uses the question sentence when a final segment has mixed speech", () => {
    const detection = detectQuestion(
      "We finished the migration. How do you handle retries?",
    );
    expect(detection.detected).toBe(true);
    expect(detection.text).toBe("How do you handle retries?");
  });
});
