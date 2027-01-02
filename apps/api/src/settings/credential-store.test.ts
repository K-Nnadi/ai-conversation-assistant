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

    const saved = await store.save("user_1", {
      provider: "deepgram",
      apiKey: "dg_test_key_9876",
    });
    expect(saved.deepgram.set).toBe(true);
    expect(saved.deepgram.hint).toBe("••••9876");
    expect(JSON.stringify(saved)).not.toContain("dg_test_key_9876");
    expect(store.savedSettings("user_1").deepgramApiKey).toBe("dg_test_key_9876");

    const cleared = await store.clear("user_1", "deepgram");
    expect(cleared.deepgram.set).toBe(false);
    expect(cleared.provider).toBe("auto");
    expect(store.savedSettings("user_1").deepgramApiKey).toBeUndefined();
  });

  test("uses a saved key for provider selection", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ca-creds-"));
    const store = new CredentialStore(join(dir, "credentials.json"));
    await store.load();
    await store.save("user_1", { provider: "openai", apiKey: "sk_saved_key" });

    const provider = selectTranscriptionProvider(
      mergeProviderEnv(store.savedSettings("user_1"), {
        TRANSCRIPTION_PROVIDER: "auto",
      }),
    );
    expect(provider.name).toBe("openai");
  });

  test("keeps one user's saved key away from another user", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ca-creds-"));
    const store = new CredentialStore(join(dir, "credentials.json"));
    await store.load();
    await store.save("user_1", {
      provider: "deepgram",
      apiKey: "dg_user_one_key",
    });

    expect(store.publicSettings("user_2").deepgram.source).not.toBe("saved");
    expect(store.savedSettings("user_2").deepgramApiKey).toBeUndefined();
    expect(JSON.stringify(store.publicSettings("user_2"))).not.toContain(
      "dg_user_one_key",
    );

    await store.clear("user_2", "all");
    expect(store.savedSettings("user_1").deepgramApiKey).toBe("dg_user_one_key");
  });
});
