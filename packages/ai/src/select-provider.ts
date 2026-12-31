import { DeepgramTranscriptionProvider } from "./deepgram";
import { OpenAiTranscriptionProvider } from "./openai";
import {
  TranscriptionUnavailableError,
  type TranscriptionProvider,
} from "./types";
import { WindowsSpeechTranscriptionProvider } from "./windows-speech";

export interface ProviderEnv {
  TRANSCRIPTION_PROVIDER?: string;
  DEEPGRAM_API_KEY?: string;
  OPENAI_API_KEY?: string;
}

export interface SavedTranscriptionSettings {
  provider?: string;
  deepgramApiKey?: string;
  openaiApiKey?: string;
}

export function mergeProviderEnv(
  saved: SavedTranscriptionSettings = {},
  env: ProviderEnv = {
    TRANSCRIPTION_PROVIDER: process.env.TRANSCRIPTION_PROVIDER,
    DEEPGRAM_API_KEY: process.env.DEEPGRAM_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  },
): ProviderEnv {
  return {
    TRANSCRIPTION_PROVIDER:
      saved.provider?.trim() || env.TRANSCRIPTION_PROVIDER || "auto",
    DEEPGRAM_API_KEY: saved.deepgramApiKey?.trim() || env.DEEPGRAM_API_KEY,
    OPENAI_API_KEY: saved.openaiApiKey?.trim() || env.OPENAI_API_KEY,
  };
}

export function selectTranscriptionProvider(
  env: ProviderEnv = {
    TRANSCRIPTION_PROVIDER: process.env.TRANSCRIPTION_PROVIDER,
    DEEPGRAM_API_KEY: process.env.DEEPGRAM_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  },
): TranscriptionProvider {
  const requested = (env.TRANSCRIPTION_PROVIDER ?? "auto").toLowerCase();

  if (requested === "deepgram" || (requested === "auto" && env.DEEPGRAM_API_KEY)) {
    if (!env.DEEPGRAM_API_KEY) {
      throw new TranscriptionUnavailableError(
        "DEEPGRAM_API_KEY is required for the Deepgram transcription provider.",
      );
    }
    return new DeepgramTranscriptionProvider(env.DEEPGRAM_API_KEY);
  }

  if (requested === "openai" || (requested === "auto" && env.OPENAI_API_KEY)) {
    if (!env.OPENAI_API_KEY) {
      throw new TranscriptionUnavailableError(
        "OPENAI_API_KEY is required for the OpenAI transcription provider.",
      );
    }
    return new OpenAiTranscriptionProvider(env.OPENAI_API_KEY);
  }

  if (
    requested === "windows-speech" ||
    requested === "local" ||
    requested === "auto"
  ) {
    if (process.platform === "win32") {
      return new WindowsSpeechTranscriptionProvider();
    }
    throw new TranscriptionUnavailableError(
      "No transcription provider is configured. Set DEEPGRAM_API_KEY or OPENAI_API_KEY, or run the API on Windows to use local speech recognition.",
    );
  }

  throw new TranscriptionUnavailableError(
    `Unknown transcription provider: ${requested}`,
  );
}
