export const TRANSCRIPT_SAMPLE_RATE = 16_000;
export const TRANSCRIPT_CHANNELS = 1;
export const TRANSCRIPT_ENCODING = "pcm_s16le" as const;
export const TRANSCRIPT_FRAME_MS = 100;
export const TRANSCRIPT_FRAME_SAMPLES =
  (TRANSCRIPT_SAMPLE_RATE * TRANSCRIPT_FRAME_MS) / 1000;

export function pcm16leBytesForMs(durationMs: number): number {
  return Math.round((TRANSCRIPT_SAMPLE_RATE * durationMs) / 1000) * 2;
}

export function audioMsFromPcm16leBytes(byteLength: number): number {
  if (byteLength <= 0) {
    return 0;
  }
  return (byteLength / 2 / TRANSCRIPT_SAMPLE_RATE) * 1000;
}
