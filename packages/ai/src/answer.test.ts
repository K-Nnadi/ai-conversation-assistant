import { describe, expect, test } from "bun:test";
import { OpenAiAnswerProvider, selectAnswerProvider } from "./answer";

describe("answer provider selection", () => {
  test("returns null when no OpenAI key is configured", () => {
    expect(
      selectAnswerProvider({
        TRANSCRIPTION_PROVIDER: "windows-speech",
      }),
    ).toBeNull();
  });

  test("prefers a configured OpenAI key", () => {
    const provider = selectAnswerProvider({
      OPENAI_API_KEY: "sk_test_answer_key",
    });
    expect(provider?.name).toBe("openai");
  });
});

describe("OpenAI answer adapter", () => {
  test("streams deltas and does not leak the API key in errors", async () => {
    const originalFetch = globalThis.fetch;
    const deltas: string[] = [];
    globalThis.fetch = (async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"Start with "}}]}\n\n',
            ),
          );
          controller.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"the tradeoff."}}]}\n\n',
            ),
          );
          controller.enqueue(
            encoder.encode('data: {"usage":{"total_tokens":12}}\n\n'),
          );
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const provider = new OpenAiAnswerProvider("sk_secret_answer_key");
      const result = await provider.generate({
        question: "How do you handle retries?",
        transcriptContext: ["How do you handle retries?"],
        onDelta: (delta) => {
          deltas.push(delta);
        },
      });
      expect(deltas.join("")).toBe("Start with the tradeoff.");
      expect(result.text).toBe("Start with the tradeoff.");
      expect(result.tokens).toBe(12);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("hides provider failures behind a generic error", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("invalid api key sk_secret_answer_key", {
        status: 401,
      })) as unknown as typeof fetch;

    try {
      const provider = new OpenAiAnswerProvider("sk_secret_answer_key");
      await expect(
        provider.generate({
          question: "What is your notice period?",
          transcriptContext: [],
          onDelta: () => undefined,
        }),
      ).rejects.toThrow("OpenAI could not generate a reply");
    } catch (error) {
      expect(String(error)).not.toContain("sk_secret_answer_key");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
