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

interface StoredCredentialFile {
  users: Record<string, StoredCredentials>;
}

const PROVIDERS = new Set<TranscriptionProviderChoice>([
  "auto",
  "deepgram",
  "openai",
  "windows-speech",
]);

const LEGACY_USER_ID = "dev-user";

export class CredentialStore {
  private cache: StoredCredentialFile = { users: {} };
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
      this.cache = parseCredentialFile(JSON.parse(raw) as unknown);
    } catch {
      this.cache = { users: {} };
    }
    this.loaded = true;
  }

  savedSettings(userId: string): SavedTranscriptionSettings {
    const stored = this.userSettings(userId);
    return {
      provider: stored.provider,
      deepgramApiKey: stored.deepgramApiKey,
      openaiApiKey: stored.openaiApiKey,
    };
  }

  resolveProvider(userId: string) {
    return selectTranscriptionProvider(mergeProviderEnv(this.savedSettings(userId)));
  }

  resolveEnvironmentProvider() {
    return selectTranscriptionProvider(
      mergeProviderEnv({ provider: "auto" }),
    );
  }

  resolveAnswerProvider(userId: string): AnswerProvider | null {
    return resolveAnswerProviderFromSettings(this.savedSettings(userId));
  }

  publicSettings(userId: string): PublicTranscriptionSettings {
    const stored = this.userSettings(userId);
    const merged = mergeProviderEnv(this.savedSettings(userId));
    let activeProvider = "unavailable";
    try {
      activeProvider = selectTranscriptionProvider(merged).name;
    } catch {
      activeProvider = "unavailable";
    }

    return {
      provider: stored.provider,
      deepgram: keyStatus(
        stored.deepgramApiKey,
        process.env.DEEPGRAM_API_KEY,
      ),
      openai: keyStatus(stored.openaiApiKey, process.env.OPENAI_API_KEY),
      activeProvider,
    };
  }

  async save(
    userId: string,
    input: {
      provider?: string;
      apiKey?: string;
    },
  ): Promise<PublicTranscriptionSettings> {
    await this.load();
    const current = { ...this.userSettings(userId) };
    if (input.provider) {
      const provider = input.provider.toLowerCase() as TranscriptionProviderChoice;
      if (!PROVIDERS.has(provider)) {
        throw new Error("Unknown transcription provider");
      }
      current.provider = provider;
    }

    const apiKey = input.apiKey?.trim();
    if (apiKey) {
      if (current.provider === "openai") {
        current.openaiApiKey = apiKey;
      } else if (current.provider === "deepgram") {
        current.deepgramApiKey = apiKey;
      } else {
        throw new Error(
          "Choose Deepgram or OpenAI before saving an API key",
        );
      }
    }

    this.cache.users[userId] = current;
    await this.persist();
    return this.publicSettings(userId);
  }

  async clear(
    userId: string,
    provider: "deepgram" | "openai" | "all",
  ): Promise<PublicTranscriptionSettings> {
    await this.load();
    const current = { ...this.userSettings(userId) };
    if (provider === "deepgram" || provider === "all") {
      delete current.deepgramApiKey;
    }
    if (provider === "openai" || provider === "all") {
      delete current.openaiApiKey;
    }
    if (
      (provider === "deepgram" || provider === "all") &&
      current.provider === "deepgram" &&
      !current.deepgramApiKey
    ) {
      current.provider = "auto";
    }
    if (
      (provider === "openai" || provider === "all") &&
      current.provider === "openai" &&
      !current.openaiApiKey
    ) {
      current.provider = "auto";
    }
    this.cache.users[userId] = current;
    await this.persist();
    return this.publicSettings(userId);
  }

  private userSettings(userId: string): StoredCredentials {
    return this.cache.users[userId] ?? { provider: "auto" };
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(this.cache), {
      encoding: "utf8",
      mode: 0o600,
    });
  }
}

function parseCredentialFile(raw: unknown): StoredCredentialFile {
  if (!raw || typeof raw !== "object") {
    return { users: {} };
  }
  const value = raw as Record<string, unknown>;
  if (value.users && typeof value.users === "object") {
    const users: Record<string, StoredCredentials> = {};
    for (const [userId, entry] of Object.entries(
      value.users as Record<string, unknown>,
    )) {
      users[userId] = normalizeStored(entry);
    }
    return { users };
  }
  if ("provider" in value || "deepgramApiKey" in value || "openaiApiKey" in value) {
    return { users: { [LEGACY_USER_ID]: normalizeStored(value) } };
  }
  return { users: {} };
}

function normalizeStored(raw: unknown): StoredCredentials {
  const parsed = (raw ?? {}) as StoredCredentials;
  return {
    provider: PROVIDERS.has(parsed.provider) ? parsed.provider : "auto",
    deepgramApiKey: parsed.deepgramApiKey,
    openaiApiKey: parsed.openaiApiKey,
  };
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
