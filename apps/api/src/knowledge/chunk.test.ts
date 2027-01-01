import { describe, expect, test } from "bun:test";
import { retrieveRelevantChunks } from "./chunk";

const cv =
  "Jane Doe is a software engineer with eight years building payment systems at Acme. Skills include TypeScript and Postgres.";

describe("knowledge chunk retrieval", () => {
  test("prefers chunks that share keywords with the question", () => {
    const hits = retrieveRelevantChunks(
      [
        "Office snacks are restocked on Friday.",
        "The billing service retries failed Stripe webhooks.",
      ],
      "How do Stripe webhook retries work?",
    );
    expect(hits[0]).toBe("The billing service retries failed Stripe webhooks.");
    expect(hits).toContain("Office snacks are restocked on Friday.");
  });

  test("keeps more selected chunks available for a detailed answer", () => {
    const chunks = Array.from({ length: 14 }, (_, index) => `Career detail ${index + 1}`);
    const hits = retrieveRelevantChunks(chunks, "Tell me about yourself.");
    expect(hits).toHaveLength(12);
    expect(hits[0]).toBe("Career detail 1");
    expect(hits).toContain("Career detail 14");
  });

  test("falls back to selected CV chunks when the question shares no keywords", () => {
    const hits = retrieveRelevantChunks([cv], "Tell me about yourself.");
    expect(hits).toEqual([cv]);
  });

  test("keeps later CV chunks so education is not dropped", () => {
    const chunks = [
      "Professional summary for a software engineer.",
      "Backend skills in TypeScript and PostgreSQL.",
      "Recent platform work on payments.",
      "Earlier junior developer work.",
      "Education: MSc Aerospace Engineering and BEng Mechanical Engineering.",
    ];
    const hits = retrieveRelevantChunks(chunks, "Tell me about yourself.", 4);
    expect(hits[0]).toContain("Professional summary");
    expect(hits.join(" ")).toContain("Education: MSc Aerospace Engineering");
  });
});
