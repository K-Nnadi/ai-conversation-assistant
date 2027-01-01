import {
  DEFAULT_ANSWER_STYLE,
  parseAnswerStyle,
  type AnswerStyle,
} from "@conversation-assistant/shared";
import { readJson, writeJson } from "./storage";

export const ANSWER_STYLE_KEY = "conversation-assistant.answer-style";

export async function loadAnswerStyle(): Promise<AnswerStyle> {
  const stored = await readJson<{ answerStyle?: unknown }>(ANSWER_STYLE_KEY);
  return stored ? parseAnswerStyle(stored.answerStyle) : DEFAULT_ANSWER_STYLE;
}

export async function saveAnswerStyle(answerStyle: AnswerStyle): Promise<void> {
  await writeJson(ANSWER_STYLE_KEY, { answerStyle });
}
