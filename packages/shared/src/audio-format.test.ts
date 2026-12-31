import { describe, expect, test } from "bun:test";
import { audioMsFromPcm16leBytes, pcm16leBytesForMs } from "./audio-format";

describe("transcript audio format", () => {
  test("converts 100 ms of 16 kHz mono PCM into bytes and back", () => {
    expect(pcm16leBytesForMs(100)).toBe(3200);
    expect(audioMsFromPcm16leBytes(3200)).toBe(100);
  });
});
