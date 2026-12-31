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
