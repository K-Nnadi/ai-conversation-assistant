import {
  DEFAULT_ANSWER_STYLE,
  parseAnswerStyle,
  type AnswerStyle,
} from "@conversation-assistant/shared";

const STORAGE_KEY = "conversation-assistant-answer-style";

export function loadAnswerStyle(): AnswerStyle {
  try {
    return parseAnswerStyle(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_ANSWER_STYLE;
  }
}

export function saveAnswerStyle(style: AnswerStyle): void {
  localStorage.setItem(STORAGE_KEY, style);
}
