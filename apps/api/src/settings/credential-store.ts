import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  maskSecret,
  mergeProviderEnv,
  resolveAnswerProviderFromSettings,
  selectTranscriptionProvider,
  type AnswerProvider,
  type SavedTranscriptionSettings,
} from "@conversation-assistant/ai";

export type TranscriptionProviderChoice =
  | "auto"
  | "deepgram"
  | "openai"
  | "windows-speech";

export interface PublicKeyStatus {
  set: boolean;
  hint: string | null;
  source: "saved" | "environment" | null;
}

export interface PublicTranscriptionSettings {
  provider: TranscriptionProviderChoice;
  deepgram: PublicKeyStatus;
  openai: PublicKeyStatus;
  activeProvider: string;
}

interface StoredCredentials {
  provider: TranscriptionProviderChoice;
  deepgramApiKey?: string;
  openaiApiKey?: string;
}

const PROVIDERS = new Set<TranscriptionProviderChoice>([
  "auto",
  "deepgram",
  "openai",
  "windows-speech",
]);

export class CredentialStore {
  private cache: StoredCredentials = { provider: "auto" };
  private loaded = false;

  constructor(
    private readonly filePath = process.env.CREDENTIALS_PATH ??
      join(homedir(), ".conversation-assistant", "credentials.json"),
  ) {}

  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as StoredCredentials;
      this.cache = {
        provider: PROVIDERS.has(parsed.provider) ? parsed.provider : "auto",
        deepgramApiKey: parsed.deepgramApiKey,
        openaiApiKey: parsed.openaiApiKey,
      };
    } catch {
      this.cache = { provider: "auto" };
    }
    this.loaded = true;
  }

  savedSettings(): SavedTranscriptionSettings {
    return {
      provider: this.cache.provider,
      deepgramApiKey: this.cache.deepgramApiKey,
      openaiApiKey: this.cache.openaiApiKey,
    };
  }

  resolveProvider() {
    return selectTranscriptionProvider(mergeProviderEnv(this.savedSettings()));
  }

  resolveAnswerProvider(): AnswerProvider | null {
    return resolveAnswerProviderFromSettings(this.savedSettings());
  }

  publicSettings(): PublicTranscriptionSettings {
    const merged = mergeProviderEnv(this.savedSettings());
    let activeProvider = "unavailable";
    try {
      activeProvider = selectTranscriptionProvider(merged).name;
    } catch {
      activeProvider = "unavailable";
    }

    return {
      provider: this.cache.provider,
      deepgram: keyStatus(
        this.cache.deepgramApiKey,
        process.env.DEEPGRAM_API_KEY,
      ),
      openai: keyStatus(this.cache.openaiApiKey, process.env.OPENAI_API_KEY),
      activeProvider,
    };
  }

  async save(input: {
    provider?: string;
    apiKey?: string;
  }): Promise<PublicTranscriptionSettings> {
    await this.load();
    if (input.provider) {
      const provider = input.provider.toLowerCase() as TranscriptionProviderChoice;
      if (!PROVIDERS.has(provider)) {
        throw new Error("Unknown transcription provider");
      }
      this.cache.provider = provider;
    }

    const apiKey = input.apiKey?.trim();
    if (apiKey) {
      if (this.cache.provider === "openai") {
        this.cache.openaiApiKey = apiKey;
      } else if (this.cache.provider === "deepgram") {
        this.cache.deepgramApiKey = apiKey;
      } else {
        throw new Error(
          "Choose Deepgram or OpenAI before saving an API key",
        );
      }
    }

    await this.persist();
    return this.publicSettings();
  }

  async clear(provider: "deepgram" | "openai" | "all"): Promise<PublicTranscriptionSettings> {
    await this.load();
    if (provider === "deepgram" || provider === "all") {
      delete this.cache.deepgramApiKey;
    }
    if (provider === "openai" || provider === "all") {
      delete this.cache.openaiApiKey;
    }
    if (
      (provider === "deepgram" || provider === "all") &&
      this.cache.provider === "deepgram" &&
      !this.cache.deepgramApiKey
    ) {
      this.cache.provider = "auto";
    }
    if (
      (provider === "openai" || provider === "all") &&
      this.cache.provider === "openai" &&
      !this.cache.openaiApiKey
    ) {
      this.cache.provider = "auto";
    }
    await this.persist();
    return this.publicSettings();
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(this.cache), {
      encoding: "utf8",
      mode: 0o600,
    });
  }
}

function keyStatus(
  saved: string | undefined,
  environment: string | undefined,
): PublicKeyStatus {
  if (saved?.trim()) {
    return { set: true, hint: maskSecret(saved), source: "saved" };
  }
  if (environment?.trim()) {
    return { set: true, hint: maskSecret(environment), source: "environment" };
  }
  return { set: false, hint: null, source: null };
}
