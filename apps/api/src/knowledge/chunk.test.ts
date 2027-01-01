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
    expect(hits).toEqual([
      "The billing service retries failed Stripe webhooks.",
    ]);
  });

  test("falls back to selected CV chunks when the question shares no keywords", () => {
    const hits = retrieveRelevantChunks([cv], "Tell me about yourself.");
    expect(hits).toEqual([cv]);
  });
});
