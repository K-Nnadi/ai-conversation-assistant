import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import {
  parseAnswerStyle,
  uniqueAnswerSources,
  type AnswerStyle,
} from "@conversation-assistant/shared";
import { sanitizeProviderError } from "./api-errors";

export interface TranscriptLine {
  segmentId: string;
  text: string;
  final: boolean;
}

export interface TranslationLine {
  segmentId: string;
  text: string;
  targetLanguage: string;
  uncertain: boolean;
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

export type DesktopCaptureStatus =
  | "unknown"
  | "capturing"
  | "paused"
  | "ended"
  | "error";

export interface LiveViewState {
  lines: TranscriptLine[];
  partial: TranscriptLine | null;
  translations: TranslationLine[];
  translationPartial: TranslationLine | null;
  lastSequence: number;
  seenEventIds: string[];
  error: string | null;
  usageAudioMs: number;
  answerTokens: number;
  question: DetectedQuestion | null;
  answer: AnswerViewState;
  questions: DetectedQuestion[];
  answers: LiveTranscriptAnswer[];
  desktopStatus: DesktopCaptureStatus;
}

export interface LiveTranscriptAnswer {
  answerId: string;
  questionId: string | null;
  text: string;
  answerStyle: AnswerStyle;
  streaming: boolean;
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

export const emptyLiveState: LiveViewState = {
  lines: [],
  partial: null,
  translations: [],
  translationPartial: null,
  lastSequence: 0,
  seenEventIds: [],
  error: null,
  usageAudioMs: 0,
  answerTokens: 0,
  question: null,
  answer: emptyAnswerState,
  questions: [],
  answers: [],
  desktopStatus: "unknown",
};

export function applySessionEvent(
  state: LiveViewState,
  event: SessionEventEnvelope,
): LiveViewState {
  if (event.eventId && state.seenEventIds.includes(event.eventId)) {
    return state;
  }
  if (event.sequence > 0 && event.sequence <= state.lastSequence) {
    return state;
  }

  const next: LiveViewState = {
    ...state,
    lastSequence: Math.max(state.lastSequence, event.sequence),
    seenEventIds:
      event.eventId && event.sequence > 0
        ? [...state.seenEventIds, event.eventId].slice(-400)
        : state.seenEventIds,
  };

  switch (event.payload.type) {
    case "session.started":
    case "session.resumed":
      return { ...next, desktopStatus: "capturing" };
    case "session.paused":
      return { ...next, desktopStatus: "paused" };
    case "session.ended":
      return {
        ...next,
        desktopStatus: "ended",
        partial: null,
        translationPartial: null,
        answer: { ...next.answer, streaming: false },
      };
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
      const lines = next.lines.filter((line) => line.segmentId !== segmentId);
      lines.push({
        segmentId,
        text: event.payload.text,
        final: true,
      });
      return {
        ...next,
        lines,
        partial: next.partial?.segmentId === segmentId ? null : next.partial,
      };
    }
    case "translation.partial":
      return {
        ...next,
        translationPartial: {
          segmentId: event.payload.segmentId,
          text: event.payload.text,
          targetLanguage: event.payload.targetLanguage,
          uncertain: event.payload.uncertain,
          final: false,
        },
      };
    case "translation.final": {
      const payload = event.payload;
      const translations = next.translations.filter(
        (line) => line.segmentId !== payload.segmentId,
      );
      translations.push({
        segmentId: payload.segmentId,
        text: payload.text,
        targetLanguage: payload.targetLanguage,
        uncertain: payload.uncertain,
        final: true,
      });
      return {
        ...next,
        translations,
        translationPartial:
          next.translationPartial?.segmentId === payload.segmentId
            ? null
            : next.translationPartial,
      };
    }
    case "question.detected": {
      const question = {
        questionId: event.payload.questionId,
        text: event.payload.text,
        manual: event.payload.manual,
      };
      return {
        ...next,
        question,
        questions: next.questions.some((entry) => entry.questionId === question.questionId)
          ? next.questions
          : [...next.questions, question],
        answer: { ...emptyAnswerState, versions: {} },
      };
    }
    case "answer.started": {
      const answerStyle = parseAnswerStyle(event.payload.answerStyle);
      const versions = rememberAnswerVersion(next.answer, event.payload.questionId);
      const cached = versions[answerStyle];
      return {
        ...next,
        answers: upsertTranscriptAnswer(next.answers, {
          answerId: event.payload.answerId,
          questionId: event.payload.questionId,
          text: cached?.text ?? "",
          answerStyle,
          streaming: !cached,
        }),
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
      const draft = `${next.answer.draft}${event.payload.delta}`;
      return {
        ...next,
        answers: upsertTranscriptAnswer(next.answers, {
          answerId: event.payload.answerId,
          questionId: next.answer.questionId,
          text: draft,
          answerStyle: next.answer.answerStyle,
          streaming: true,
        }),
        answer: {
          ...next.answer,
          answerId: event.payload.answerId,
          draft,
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
        answers: upsertTranscriptAnswer(next.answers, {
          answerId: event.payload.answerId,
          questionId: event.payload.questionId ?? next.answer.questionId,
          text: event.payload.text,
          answerStyle,
          streaming: false,
        }),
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
        error: sanitizeProviderError(event.payload.message),
        desktopStatus: next.desktopStatus === "ended" ? "ended" : next.desktopStatus,
        answer: { ...next.answer, streaming: false },
      };
    default:
      return next;
  }
}

export function applySessionEvents(
  state: LiveViewState,
  events: readonly SessionEventEnvelope[],
): LiveViewState {
  return events.reduce(applySessionEvent, state);
}

export function resetLiveState(): LiveViewState {
  return {
    ...emptyLiveState,
    lines: [],
    translations: [],
    seenEventIds: [],
    answer: { ...emptyAnswerState, versions: {} },
  };
}

export function showAnswerStyle(
  state: LiveViewState,
  answerStyle: AnswerStyle,
): LiveViewState {
  const versions = rememberAnswerVersion(
    state.answer,
    state.question?.questionId ?? state.answer.questionId,
  );
  const cached = versions[answerStyle];
  if (cached) {
    return {
      ...state,
      answers: upsertTranscriptAnswer(state.answers, {
        answerId: cached.answerId,
        questionId: state.answer.questionId ?? state.question?.questionId ?? null,
        text: cached.text,
        answerStyle,
        streaming: false,
      }),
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

export function transcriptAnswerForQuestion(
  questionId: string,
  answers: LiveTranscriptAnswer[],
  currentQuestionId: string | null,
  selectedStyle: AnswerStyle,
): LiveTranscriptAnswer | null {
  const matching = answers.filter(
    (answer) => answer.questionId === questionId && answer.text.trim(),
  );
  if (matching.length === 0) {
    return null;
  }
  if (questionId === currentQuestionId) {
    const selected = matching.filter((answer) => answer.answerStyle === selectedStyle);
    if (selected.length > 0) {
      return selected[selected.length - 1] ?? null;
    }
  }
  return matching[matching.length - 1] ?? null;
}

function upsertTranscriptAnswer(
  answers: LiveTranscriptAnswer[],
  next: LiveTranscriptAnswer,
): LiveTranscriptAnswer[] {
  const index = answers.findIndex((answer) => answer.answerId === next.answerId);
  if (index === -1) {
    return [...answers, next];
  }
  const copy = [...answers];
  copy[index] = next;
  return copy;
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

export function desktopCaptureLabel(status: DesktopCaptureStatus): string {
  switch (status) {
    case "capturing":
      return "Desktop capture is active";
    case "paused":
      return "Desktop capture is paused";
    case "ended":
      return "Desktop session ended";
    case "error":
      return "Desktop session reported an error";
    default:
      return "Waiting for desktop capture status";
  }
}
