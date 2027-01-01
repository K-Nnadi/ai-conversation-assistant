import { z } from "zod";

export const answerStyleSchema = z.enum(["talking_points", "full_response"]);
export type AnswerStyle = z.infer<typeof answerStyleSchema>;

export const DEFAULT_ANSWER_STYLE: AnswerStyle = "talking_points";

export const ANSWER_STYLE_LABELS: Record<AnswerStyle, string> = {
  talking_points: "Talking points",
  full_response: "Full response",
};

export function parseAnswerStyle(value: unknown): AnswerStyle {
  const parsed = answerStyleSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_ANSWER_STYLE;
}

export function answerCardTitle(style: AnswerStyle): string {
  return style === "full_response" ? "Full response" : "Suggested talking points";
}
