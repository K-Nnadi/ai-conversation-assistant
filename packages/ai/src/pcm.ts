export function decodeBase64Pcm(payload: string): Uint8Array {
  return Uint8Array.from(Buffer.from(payload, "base64"));
}

export function encodeBase64Pcm(pcm: Uint8Array): string {
  return Buffer.from(pcm).toString("base64");
}

export function resamplePcm16le(
  input: Uint8Array,
  fromRate: number,
  toRate: number,
): Uint8Array {
  if (fromRate === toRate || input.byteLength < 2) {
    return input;
  }

  const sampleCount = Math.floor(input.byteLength / 2);
  const view = new DataView(input.buffer, input.byteOffset, sampleCount * 2);
  const ratio = fromRate / toRate;
  const outputCount = Math.max(1, Math.round(sampleCount / ratio));
  const output = new Uint8Array(outputCount * 2);
  const outView = new DataView(output.buffer);

  for (let i = 0; i < outputCount; i += 1) {
    const src = i * ratio;
    const left = Math.min(sampleCount - 1, Math.floor(src));
    const right = Math.min(sampleCount - 1, left + 1);
    const frac = src - left;
    const a = view.getInt16(left * 2, true);
    const b = view.getInt16(right * 2, true);
    const sample = Math.round(a + (b - a) * frac);
    outView.setInt16(i * 2, sample, true);
  }

  return output;
}

export function pcm16leRms(pcm: Uint8Array): number {
  const sampleCount = Math.floor(pcm.byteLength / 2);
  if (sampleCount === 0) {
    return 0;
  }
  const view = new DataView(pcm.buffer, pcm.byteOffset, sampleCount * 2);
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sumSquares += sample * sample;
  }
  return Math.sqrt(sumSquares / sampleCount);
}
