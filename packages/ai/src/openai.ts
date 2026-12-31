import { randomUUID } from "node:crypto";
import { encodeBase64Pcm, resamplePcm16le } from "./pcm";
import type {
  TranscriptionProvider,
  TranscriptionSession,
  TranscriptionStartOptions,
} from "./types";

const OPENAI_SAMPLE_RATE = 24_000;

export class OpenAiTranscriptionProvider implements TranscriptionProvider {
  readonly name = "openai";
  readonly streaming = true;

  constructor(private readonly apiKey: string) {}

  async start(
    options: TranscriptionStartOptions,
  ): Promise<TranscriptionSession> {
    const socket = new WebSocket(
      "wss://api.openai.com/v1/realtime?intent=transcription",
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      } as unknown as string[],
    );

    await waitForOpen(socket);

    socket.send(
      JSON.stringify({
        type: "session.update",
        session: {
          type: "transcription",
          audio: {
            input: {
              format: {
                type: "audio/pcm",
                rate: OPENAI_SAMPLE_RATE,
              },
              transcription: {
                model: "gpt-live-transcribe",
                language:
                  options.language && options.language !== "auto"
                    ? options.language
                    : undefined,
              },
              turn_detection: null,
            },
          },
        },
      }),
    );

    let currentSegment = randomUUID();
    let partial = "";
    let elapsedMs = 0;
    let pendingCommit = false;
    let silenceMs = 0;
    let speechMs = 0;

    socket.addEventListener("message", (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as {
          type?: string;
          delta?: string;
          transcript?: string;
          error?: { message?: string };
        };
        if (parsed.type === "error") {
          options.onError(
            new Error(parsed.error?.message ?? "OpenAI transcription error"),
          );
          return;
        }
        if (
          parsed.type === "conversation.item.input_audio_transcription.delta" &&
          parsed.delta
        ) {
          partial += parsed.delta;
          options.onChunk({
            kind: "partial",
            segmentId: currentSegment,
            text: partial,
            startedAtMs: Math.max(0, elapsedMs - 1000),
          });
        }
        if (
          parsed.type ===
            "conversation.item.input_audio_transcription.completed" &&
          parsed.transcript
        ) {
          options.onChunk({
            kind: "final",
            segmentId: currentSegment,
            text: parsed.transcript,
            startedAtMs: Math.max(0, elapsedMs - 1000),
            endedAtMs: elapsedMs,
          });
          currentSegment = randomUUID();
          partial = "";
          pendingCommit = false;
        }
      } catch (error) {
        options.onError(
          error instanceof Error ? error : new Error("OpenAI parse failed"),
        );
      }
    });

    socket.addEventListener("error", () => {
      options.onError(new Error("OpenAI streaming connection failed"));
    });

    return {
      sendAudio(pcmS16le: Uint8Array) {
        if (socket.readyState !== WebSocket.OPEN) {
          return;
        }
        const resampled = resamplePcm16le(
          pcmS16le,
          options.sampleRate,
          OPENAI_SAMPLE_RATE,
        );
        const durationMs = (pcmS16le.byteLength / 2 / options.sampleRate) * 1000;
        elapsedMs += durationMs;
        socket.send(
          JSON.stringify({
            type: "input_audio_buffer.append",
            audio: encodeBase64Pcm(resampled),
          }),
        );

        const rms = rms16(pcmS16le);
        if (rms > 0.02) {
          speechMs += durationMs;
          silenceMs = 0;
        } else if (speechMs > 0) {
          silenceMs += durationMs;
        }

        if (!pendingCommit && speechMs >= 400 && silenceMs >= 700) {
          pendingCommit = true;
          speechMs = 0;
          silenceMs = 0;
          socket.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
        }
      },
      async close() {
        if (socket.readyState === WebSocket.OPEN) {
          if (speechMs > 0) {
            socket.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
          }
          socket.close();
        }
      },
    };
  }
}

function rms16(pcm: Uint8Array): number {
  const count = Math.floor(pcm.byteLength / 2);
  if (count === 0) {
    return 0;
  }
  const view = new DataView(pcm.buffer, pcm.byteOffset, count * 2);
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sum += sample * sample;
  }
  return Math.sqrt(sum / count);
}

function waitForOpen(socket: WebSocket): Promise<void> {
  if (socket.readyState === WebSocket.OPEN) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("OpenAI connection timed out"));
    }, 10_000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Unable to open OpenAI streaming connection"));
    });
  });
}
