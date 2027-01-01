export interface TranscriptChunk {
  kind: "partial" | "final";
  segmentId: string;
  text: string;
  language?: string;
  startedAtMs: number;
  endedAtMs?: number;
}

export interface TranscriptionStartOptions {
  sampleRate: number;
  language?: string;
  onChunk: (chunk: TranscriptChunk) => void;
  onError: (error: Error) => void;
}

export interface TranscriptionSession {
  sendAudio(pcmS16le: Uint8Array): void | Promise<void>;
  close(): Promise<void>;
}

export interface TranscriptionProvider {
  readonly name: string;
  readonly streaming: boolean;
  start(options: TranscriptionStartOptions): Promise<TranscriptionSession>;
}

export class TranscriptionUnavailableError extends Error {
  readonly code = "transcription_unavailable";

  constructor(message: string) {
    super(message);
    this.name = "TranscriptionUnavailableError";
  }
}

export interface AnswerKnowledgeHit {
  sourceId: number;
  title: string;
  url: string | null;
  excerpt: string;
}

export interface AnswerGenerateOptions {
  question: string;
  transcriptContext: string[];
  knowledgeContext?: string[];
  knowledgeHits?: AnswerKnowledgeHit[];
  knowledgeMissing?: boolean;
  answerLanguage?: string;
  sessionMode?: string;
  interviewRole?: string;
  interviewRoleFamily?: string;
  answerStyle?: "talking_points" | "full_response";
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
}

export interface AnswerResult {
  text: string;
  tokens: number;
}

export interface AnswerProvider {
  readonly name: string;
  generate(options: AnswerGenerateOptions): Promise<AnswerResult>;
}

export class AnswerUnavailableError extends Error {
  readonly code = "answer_unavailable";

  constructor(message: string) {
    super(message);
    this.name = "AnswerUnavailableError";
  }
}
