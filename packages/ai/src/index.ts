/**
 * Provider interfaces for transcription and later AI stages.
 * Desktop clients never hold provider credentials.
 */
export type {
  TranscriptChunk,
  TranscriptionProvider,
  TranscriptionSession,
  TranscriptionStartOptions,
} from "./types";
export { TranscriptionUnavailableError } from "./types";
export { DeepgramTranscriptionProvider } from "./deepgram";
export { OpenAiTranscriptionProvider } from "./openai";
export { WindowsSpeechTranscriptionProvider } from "./windows-speech";
export {
  mergeProviderEnv,
  selectTranscriptionProvider,
  type ProviderEnv,
  type SavedTranscriptionSettings,
} from "./select-provider";
export { maskSecret } from "./mask";
export {
  decodeBase64Pcm,
  encodeBase64Pcm,
  pcm16leRms,
  resamplePcm16le,
} from "./pcm";

export interface TranslationProvider {
  readonly name: string;
}

export interface QuestionDetector {
  readonly name: string;
}

export interface KnowledgeRetriever {
  readonly name: string;
}

export interface AnswerProvider {
  readonly name: string;
}
