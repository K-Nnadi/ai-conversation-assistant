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
  desktopStatus: DesktopCaptureStatus;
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
    case "question.detected":
      return {
        ...next,
        question: {
          questionId: event.payload.questionId,
          text: event.payload.text,
          manual: event.payload.manual,
        },
        answer: emptyAnswerState,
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
    answer: { ...emptyAnswerState },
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
