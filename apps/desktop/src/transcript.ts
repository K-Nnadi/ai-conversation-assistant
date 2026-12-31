import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";

export interface TranscriptLine {
  segmentId: string;
  text: string;
  final: boolean;
}

export interface TranscriptViewState {
  lines: TranscriptLine[];
  partial: TranscriptLine | null;
  lastSequence: number;
  error: string | null;
  usageAudioMs: number;
}

export const emptyTranscriptState: TranscriptViewState = {
  lines: [],
  partial: null,
  lastSequence: 0,
  error: null,
  usageAudioMs: 0,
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
    case "session.usage.updated":
      return {
        ...next,
        usageAudioMs: event.payload.audioMs,
      };
    case "session.error":
      return {
        ...next,
        error: event.payload.message,
      };
    case "session.ended":
      return {
        ...next,
        partial: null,
      };
    default:
      return next;
  }
}

export function resetTranscriptState(): TranscriptViewState {
  return { ...emptyTranscriptState, lines: [] };
}
