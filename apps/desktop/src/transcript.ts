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

export interface CachedAnswerVersion {
  answerId: string;
  text: string;
  sources: Array<{ sourceId: number; title: string; url: string | null }>;
  knowledgeMissing: boolean;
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
  versions: Partial<Record<AnswerStyle, CachedAnswerVersion>>;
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
  versions: {},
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
        answer: { ...emptyAnswerState, versions: {} },
        error: next.error,
      };
    case "answer.started": {
      const answerStyle = parseAnswerStyle(event.payload.answerStyle);
      const versions = rememberAnswerVersion(next.answer, event.payload.questionId);
      const cached = versions[answerStyle];
      return {
        ...next,
        answer: cached
          ? {
              answerId: event.payload.answerId,
              questionId: event.payload.questionId,
              draft: cached.text,
              text: cached.text,
              streaming: false,
              sources: cached.sources,
              knowledgeMissing: cached.knowledgeMissing,
              answerStyle,
              versions,
            }
          : {
              answerId: event.payload.answerId,
              questionId: event.payload.questionId,
              draft: "",
              text: "",
              streaming: true,
              sources: [],
              knowledgeMissing: false,
              answerStyle,
              versions,
            },
      };
    }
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
      const answerStyle = parseAnswerStyle(
        event.payload.answerStyle ?? next.answer.answerStyle,
      );
      const sources = uniqueAnswerSources(event.payload.sources ?? []);
      const knowledgeMissing = event.payload.knowledgeMissing === true;
      return {
        ...next,
        answer: {
          ...next.answer,
          answerId: event.payload.answerId,
          draft: event.payload.text,
          text: event.payload.text,
          streaming: false,
          sources,
          knowledgeMissing,
          answerStyle,
          versions: {
            ...next.answer.versions,
            [answerStyle]: {
              answerId: event.payload.answerId,
              text: event.payload.text,
              sources,
              knowledgeMissing,
            },
          },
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
    answer: { ...emptyAnswerState, versions: {} },
  };
}

export function showAnswerStyle(
  state: TranscriptViewState,
  answerStyle: AnswerStyle,
): TranscriptViewState {
  const versions = rememberAnswerVersion(
    state.answer,
    state.question?.questionId ?? state.answer.questionId,
  );
  const cached = versions[answerStyle];
  if (cached) {
    return {
      ...state,
      answer: {
        ...state.answer,
        answerId: cached.answerId,
        questionId: state.answer.questionId ?? state.question?.questionId ?? null,
        draft: cached.text,
        text: cached.text,
        streaming: false,
        sources: cached.sources,
        knowledgeMissing: cached.knowledgeMissing,
        answerStyle,
        versions,
      },
    };
  }
  if (!state.question && !state.answer.answerId) {
    return state;
  }
  return {
    ...state,
    answer: {
      ...emptyAnswerState,
      questionId: state.question?.questionId ?? state.answer.questionId,
      answerStyle,
      streaming: Boolean(state.question || state.answer.answerId),
      versions,
    },
  };
}

function rememberAnswerVersion(
  answer: AnswerViewState,
  questionId: string | null | undefined,
): Partial<Record<AnswerStyle, CachedAnswerVersion>> {
  if (
    !answer.answerId ||
    !answer.text ||
    answer.streaming ||
    (questionId && answer.questionId && answer.questionId !== questionId)
  ) {
    return questionId && answer.questionId && answer.questionId !== questionId
      ? {}
      : { ...answer.versions };
  }
  return {
    ...answer.versions,
    [answer.answerStyle]: {
      answerId: answer.answerId,
      text: answer.text,
      sources: answer.sources,
      knowledgeMissing: answer.knowledgeMissing,
    },
  };
}
