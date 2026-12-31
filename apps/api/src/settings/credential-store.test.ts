import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { maskSecret, mergeProviderEnv, selectTranscriptionProvider } from "@conversation-assistant/ai";
import { CredentialStore } from "./credential-store";

describe("maskSecret", () => {
  test("never returns the full key", () => {
    expect(maskSecret("dg_live_secret_1234")).toBe("••••1234");
    expect(maskSecret("abcd")).toBe("••••");
    expect(maskSecret("")).toBeNull();
  });
});

describe("credential store", () => {
  test("saves a key, returns only a mask, and clears it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ca-creds-"));
    const store = new CredentialStore(join(dir, "credentials.json"));
    await store.load();

    const saved = await store.save({
      provider: "deepgram",
      apiKey: "dg_test_key_9876",
    });
    expect(saved.deepgram.set).toBe(true);
    expect(saved.deepgram.hint).toBe("••••9876");
    expect(JSON.stringify(saved)).not.toContain("dg_test_key_9876");
    expect(store.savedSettings().deepgramApiKey).toBe("dg_test_key_9876");

    const cleared = await store.clear("deepgram");
    expect(cleared.deepgram.set).toBe(false);
    expect(cleared.provider).toBe("auto");
    expect(store.savedSettings().deepgramApiKey).toBeUndefined();
  });

  test("uses a saved key for provider selection", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ca-creds-"));
    const store = new CredentialStore(join(dir, "credentials.json"));
    await store.load();
    await store.save({ provider: "openai", apiKey: "sk_saved_key" });

    const provider = selectTranscriptionProvider(
      mergeProviderEnv(store.savedSettings(), {
        TRANSCRIPTION_PROVIDER: "auto",
      }),
    );
    expect(provider.name).toBe("openai");
  });
});
