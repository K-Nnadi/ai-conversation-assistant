export const SUMMARY_KEY_REQUIRED_MESSAGE =
  "A post-session summary could not be generated because no OpenAI key is configured.";

export interface SessionReview {
  summary: string;
  unansweredQuestions: string[];
  followUps: string[];
  feedback: string | null;
}

export async function generateSessionSummary(input: {
  apiKey: string | null;
  transcript: string[];
  questions: string[];
  answers: string[];
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const review = await generateSessionReview(input);
  return review.summary;
}

export async function generateSessionReview(input: {
  apiKey: string | null;
  transcript: string[];
  questions: string[];
  answers: string[];
  fetchImpl?: typeof fetch;
}): Promise<SessionReview> {
  if (!input.apiKey) {
    throw new Error(SUMMARY_KEY_REQUIRED_MESSAGE);
  }
  const transcript = input.transcript.map((line) => line.trim()).filter(Boolean);
  if (transcript.length === 0) {
    throw new Error("A summary could not be generated because the transcript is empty.");
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_ANSWER_MODEL?.trim() || "gpt-4o-mini",
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "Review the conversation for the user. Use only the provided transcript, questions, and answers. Do not invent facts. Reply with JSON only: {\"summary\": string, \"unansweredQuestions\": string[], \"followUps\": string[], \"feedback\": string | null}. If something is missing, leave the list empty or say it was not captured.",
        },
        {
          role: "user",
          content: [
            "Transcript:",
            ...transcript.map((line) => `- ${line}`),
            "",
            "Questions:",
            ...(input.questions.length
              ? input.questions.map((line) => `- ${line}`)
              : ["- none captured"]),
            "",
            "Answers:",
            ...(input.answers.length
              ? input.answers.map((line) => `- ${line}`)
              : ["- none captured"]),
          ].join("\n"),
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error("A post-session summary could not be generated.");
  }
  const body = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = body.choices?.[0]?.message?.content?.trim() ?? "";
  if (!text) {
    throw new Error("A post-session summary could not be generated.");
  }
  try {
    const parsed = JSON.parse(text) as Partial<SessionReview>;
    const summary = parsed.summary?.trim() ?? "";
    if (!summary) {
      throw new Error("empty");
    }
    return {
      summary,
      unansweredQuestions: Array.isArray(parsed.unansweredQuestions)
        ? parsed.unansweredQuestions.map(String).filter(Boolean)
        : [],
      followUps: Array.isArray(parsed.followUps)
        ? parsed.followUps.map(String).filter(Boolean)
        : [],
      feedback: parsed.feedback?.trim() || null,
    };
  } catch {
    return {
      summary: text,
      unansweredQuestions: [],
      followUps: [],
      feedback: null,
    };
  }
}
