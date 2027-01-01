import { describe, expect, test } from "bun:test";
import {
  OpenAiAnswerProvider,
  buildSystemPrompt,
  buildUserPrompt,
  selectAnswerProvider,
} from "./answer";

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

describe("answer prompts", () => {
  test("asks interview answers to be specific and long enough to say", () => {
    const prompt = buildSystemPrompt({
      question: "Tell me about yourself.",
      transcriptContext: [],
      sessionMode: "interview_practice",
      interviewRole: "Backend engineer",
      onDelta: () => undefined,
    });
    expect(prompt).toContain("Backend engineer");
    expect(prompt).toContain("Write points, not paragraphs");
    expect(prompt).toContain("add more points");
    expect(prompt).toContain("first-person talking points");
    expect(prompt).toContain("30 seconds to 2 minutes");
    expect(prompt).not.toContain("two or three sentences");
  });

  test("asks talking-point replies to stay as glanceable bullets", () => {
    const prompt = buildSystemPrompt({
      question: "How do you handle retries?",
      transcriptContext: [],
      sessionMode: "technical_qa",
      answerStyle: "talking_points",
      onDelta: () => undefined,
    });
    expect(prompt).toContain("Write points, not paragraphs");
    expect(prompt).toContain("starting with '- '");
    expect(prompt).toContain("add more points");
    expect(prompt).toContain("30 seconds to 2 minutes");
    expect(prompt).not.toContain("Do not use a bullet list");
    expect(prompt).not.toContain("two or three");
  });

  test("asks full-response replies to be spoken prose", () => {
    const prompt = buildSystemPrompt({
      question: "How do you handle retries?",
      transcriptContext: [],
      sessionMode: "technical_qa",
      answerStyle: "full_response",
      onDelta: () => undefined,
    });
    expect(prompt).toContain("complete sentences");
    expect(prompt).toContain("Do not use a bullet list");
    expect(prompt).toContain("30 seconds to 2 minutes");
    expect(prompt).toContain("past experience and education");
    expect(prompt).not.toContain("Write points, not paragraphs");
  });

  test("asks interview full responses to stay first-person prose", () => {
    const prompt = buildSystemPrompt({
      question: "Tell me about yourself.",
      transcriptContext: [],
      sessionMode: "interview_practice",
      interviewRole: "Backend engineer",
      answerStyle: "full_response",
      onDelta: () => undefined,
    });
    expect(prompt).toContain("Backend engineer");
    expect(prompt).toContain("first-person spoken answer");
    expect(prompt).toContain("Do not use a bullet list");
    expect(prompt).toContain("three to five short paragraphs");
    expect(prompt).toContain("30 seconds to 2 minutes");
    expect(prompt).not.toContain("Write points, not paragraphs");
  });

  test("adapts interview answers to a non-software role", () => {
    const prompt = buildSystemPrompt({
      question: "Tell me about yourself.",
      transcriptContext: [],
      sessionMode: "interview_practice",
      interviewRoleFamily: "Healthcare",
      interviewRole: "Registered nurse",
      onDelta: () => undefined,
    });
    expect(prompt).toContain("Registered nurse");
    expect(prompt).toContain("Healthcare");
    expect(prompt).toContain("patient safety");
    expect(prompt).toContain(
      "Do not answer as if every interview were a software interview",
    );
  });

  test("includes the interview role in the user prompt", () => {
    const prompt = buildUserPrompt({
      question: "Tell me about yourself.",
      transcriptContext: [],
      sessionMode: "interview_practice",
      interviewRoleFamily: "Healthcare",
      interviewRole: "Registered nurse",
      onDelta: () => undefined,
    });
    expect(prompt).toContain("Session type: interview_practice");
    expect(prompt).toContain("Interview field: Healthcare");
    expect(prompt).toContain("Interview role: Registered nurse");
  });

  test("sends selected CV and knowledge excerpts for a detailed answer", () => {
    const prompt = buildUserPrompt({
      question: "Tell me about yourself.",
      transcriptContext: [],
      sessionMode: "interview_practice",
      interviewRole: "Backend engineer",
      knowledgeHits: Array.from({ length: 12 }, (_, index) => ({
        sourceId: 1,
        title: "CV",
        url: null,
        excerpt: `Career excerpt ${index + 1}`,
      })),
      onDelta: () => undefined,
    });
    expect(prompt).toContain("Career excerpt 12");
  });

  test("allows enough tokens for a spoken answer of up to two minutes", async () => {
    const originalFetch = globalThis.fetch;
    let maxTokens = 0;
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { max_tokens?: number };
      maxTokens = body.max_tokens ?? 0;
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"A detailed reply."}}]}\n\n'),
          );
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const provider = new OpenAiAnswerProvider("sk_secret_answer_key");
      await provider.generate({
        question: "Tell me about a complex project.",
        transcriptContext: [],
        answerStyle: "full_response",
        onDelta: () => undefined,
      });
      expect(maxTokens).toBeGreaterThanOrEqual(1200);
    } finally {
      globalThis.fetch = originalFetch;
    }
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
