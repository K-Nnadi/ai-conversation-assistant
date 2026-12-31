export interface HistoryListItem {
  id: number;
  name: string;
  description: string;
  mode: string;
  status: string;
  lifecycle: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  recordAudio: boolean;
  hasRecording: boolean;
}

export interface HistoryTranscriptLine {
  segmentId: string;
  text: string;
  startedAtMs: number;
}

export interface HistoryQuestion {
  questionId: string;
  text: string;
  manual: boolean;
}

export interface HistorySourceRef {
  sourceId: number;
  title: string;
  url: string | null;
  excerpt: string;
}

export interface HistoryAnswer {
  answerId: string;
  questionId: string | null;
  text: string;
  sources: HistorySourceRef[];
  knowledgeMissing: boolean;
}

export interface HistoryTranslation {
  segmentId: string | null;
  text: string;
  targetLanguage: string | null;
}

export interface HistoryAttachedSource {
  id: number;
  title: string;
  kind: string;
  sourceUrl: string | null;
  status: string;
  version: number;
  fetchedAt: string | null;
  excerpt: string | null;
}

export interface HistoryDetail extends HistoryListItem {
  sourceLanguage: string;
  readingLanguage: string;
  answerLanguage: string;
  translationMode: string;
  transcript: HistoryTranscriptLine[];
  translations: HistoryTranslation[];
  questions: HistoryQuestion[];
  answers: HistoryAnswer[];
  sources: HistoryAttachedSource[];
  summary: string | null;
  summaryStatus: string;
  summaryError: string | null;
  feedback: string | null;
  unansweredQuestions: string[];
  followUps: string[];
}

export interface HistoryQuery {
  q?: string;
  mode?: string;
  from?: string;
  to?: string;
  sort?: "date" | "duration";
  recording?: "recorded" | "transcript_only";
}

export interface HistoryRecording {
  mimeType: string;
  bytes: Uint8Array;
}
