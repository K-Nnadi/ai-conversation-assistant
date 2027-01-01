import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import {
  parseAnswerStyle,
  uniqueAnswerSources,
  type AnswerStyle,
} from "@conversation-assistant/shared";

export interface TranscriptLine {
  segmentId: string;
  text: string;
  final: boolean;
}

export interface DetectedQuestion {
  questionId: string;
  text: string;
  manual: boolean;
}

export interface AnswerViewState {
  answerId: string | null;
  questionId: string | null;
  draft: string;
  text: string;
  streaming: boolean;
  sources: Array<{ sourceId: number; title: string; url: string | null }>;
  knowledgeMissing: boolean;
  answerStyle: AnswerStyle;
}

export interface TranscriptViewState {
  lines: TranscriptLine[];
  partial: TranscriptLine | null;
  lastSequence: number;
  error: string | null;
  usageAudioMs: number;
  answerTokens: number;
  question: DetectedQuestion | null;
  answer: AnswerViewState;
}

export const emptyAnswerState: AnswerViewState = {
  answerId: null,
  questionId: null,
  draft: "",
  text: "",
  streaming: false,
  sources: [],
  knowledgeMissing: false,
  answerStyle: "talking_points",
};

export const emptyTranscriptState: TranscriptViewState = {
  lines: [],
  partial: null,
  lastSequence: 0,
  error: null,
  usageAudioMs: 0,
  answerTokens: 0,
  question: null,
  answer: emptyAnswerState,
};

export function applySessionEvent(
  state: TranscriptViewState,
  event: SessionEventEnvelope,
): TranscriptViewState {
  if (event.sequence > 0 && event.sequence <= state.lastSequence) {
    return state;
  }

  const next: TranscriptViewState = {
    ...state,
    lastSequence: Math.max(state.lastSequence, event.sequence),
  };

  switch (event.payload.type) {
    case "transcript.partial":
      return {
        ...next,
        partial: {
          segmentId: event.payload.segmentId,
          text: event.payload.text,
          final: false,
        },
      };
    case "transcript.final": {
      const segmentId = event.payload.segmentId;
      const text = event.payload.text;
      const lines = next.lines.filter((line) => line.segmentId !== segmentId);
      lines.push({
        segmentId,
        text,
        final: true,
      });
      return {
        ...next,
        lines,
        partial: next.partial?.segmentId === segmentId ? null : next.partial,
      };
    }
    case "question.detected":
      return {
        ...next,
        question: {
          questionId: event.payload.questionId,
          text: event.payload.text,
          manual: event.payload.manual,
        },
        answer: { ...emptyAnswerState },
        error: next.error,
      };
    case "answer.started":
      return {
        ...next,
        answer: {
          answerId: event.payload.answerId,
          questionId: event.payload.questionId,
          draft: "",
          text: "",
          streaming: true,
          sources: [],
          knowledgeMissing: false,
          answerStyle: parseAnswerStyle(event.payload.answerStyle),
        },
      };
    case "answer.delta":
      if (next.answer.answerId && next.answer.answerId !== event.payload.answerId) {
        return next;
      }
      return {
        ...next,
        answer: {
          ...next.answer,
          answerId: event.payload.answerId,
          draft: `${next.answer.draft}${event.payload.delta}`,
          streaming: true,
        },
      };
    case "answer.completed":
      if (next.answer.answerId && next.answer.answerId !== event.payload.answerId) {
        return next;
      }
      return {
        ...next,
        answer: {
          ...next.answer,
          answerId: event.payload.answerId,
          draft: event.payload.text,
          text: event.payload.text,
          streaming: false,
          sources: uniqueAnswerSources(event.payload.sources ?? []),
          knowledgeMissing: event.payload.knowledgeMissing === true,
          answerStyle: parseAnswerStyle(
            event.payload.answerStyle ?? next.answer.answerStyle,
          ),
        },
      };
    case "session.usage.updated":
      return {
        ...next,
        usageAudioMs: event.payload.audioMs,
        answerTokens: event.payload.answerTokens,
      };
    case "session.error":
      return {
        ...next,
        error: event.payload.message,
        answer: {
          ...next.answer,
          streaming: false,
        },
      };
    case "session.ended":
      return {
        ...next,
        partial: null,
        answer: {
          ...next.answer,
          streaming: false,
        },
      };
    default:
      return next;
  }
}

export function resetTranscriptState(): TranscriptViewState {
  return {
    ...emptyTranscriptState,
    lines: [],
    answer: { ...emptyAnswerState },
  };
}
