import { describe, expect, test } from "bun:test";
import { resamplePcm16le } from "./pcm";
import { selectTranscriptionProvider } from "./select-provider";

describe("resamplePcm16le", () => {
  test("upsamples 16 kHz silence to 24 kHz", () => {
    const input = new Uint8Array(160 * 2);
    const output = resamplePcm16le(input, 16_000, 24_000);
    expect(output.byteLength).toBe(240 * 2);
  });
});

describe("provider selection", () => {
  test("prefers Deepgram when a key is present", () => {
    const provider = selectTranscriptionProvider({
      TRANSCRIPTION_PROVIDER: "auto",
      DEEPGRAM_API_KEY: "dg_test",
    });
    expect(provider.name).toBe("deepgram");
  });

  test("uses OpenAI when only that key is present", () => {
    const provider = selectTranscriptionProvider({
      TRANSCRIPTION_PROVIDER: "auto",
      OPENAI_API_KEY: "sk_test",
    });
    expect(provider.name).toBe("openai");
  });

  test("lets an explicit provider override auto selection", () => {
    const provider = selectTranscriptionProvider({
      TRANSCRIPTION_PROVIDER: "openai",
      DEEPGRAM_API_KEY: "dg_test",
      OPENAI_API_KEY: "sk_test",
    });
    expect(provider.name).toBe("openai");
  });
});
