import { randomUUID } from "node:crypto";
import type {
  TranscriptionProvider,
  TranscriptionSession,
  TranscriptionStartOptions,
} from "./types";

interface DeepgramResult {
  is_final?: boolean;
  speech_final?: boolean;
  start?: number;
  duration?: number;
  channel?: {
    alternatives?: Array<{ transcript?: string }>;
  };
}

export class DeepgramTranscriptionProvider implements TranscriptionProvider {
  readonly name = "deepgram";
  readonly streaming = true;

  constructor(private readonly apiKey: string) {}

  async start(
    options: TranscriptionStartOptions,
  ): Promise<TranscriptionSession> {
    const params = new URLSearchParams({
      model: "nova-3",
      encoding: "linear16",
      sample_rate: String(options.sampleRate),
      channels: "1",
      interim_results: "true",
      punctuate: "true",
      endpointing: "400",
    });
    if (options.language && options.language !== "auto") {
      params.set("language", options.language);
    }

    const socket = new WebSocket(
      `wss://api.deepgram.com/v1/listen?${params.toString()}`,
      {
        headers: {
          Authorization: `Token ${this.apiKey}`,
        },
      } as unknown as string[],
    );

    await waitForOpen(socket);

    let segmentId = randomUUID();
    let closed = false;

    socket.addEventListener("message", (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as DeepgramResult;
        const text = parsed.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
        if (!text) {
          return;
        }
        const startedAtMs = Math.round((parsed.start ?? 0) * 1000);
        const endedAtMs = parsed.duration
          ? startedAtMs + Math.round(parsed.duration * 1000)
          : undefined;
        if (parsed.is_final) {
          options.onChunk({
            kind: "final",
            segmentId,
            text,
            startedAtMs,
            endedAtMs,
          });
          segmentId = randomUUID();
        } else {
          options.onChunk({
            kind: "partial",
            segmentId,
            text,
            startedAtMs,
            endedAtMs,
          });
        }
      } catch (error) {
        options.onError(
          error instanceof Error ? error : new Error("Deepgram parse failed"),
        );
      }
    });

    socket.addEventListener("error", () => {
      options.onError(new Error("Deepgram streaming connection failed"));
    });

    socket.addEventListener("close", () => {
      closed = true;
    });

    return {
      sendAudio(pcmS16le: Uint8Array) {
        if (!closed && socket.readyState === WebSocket.OPEN) {
          socket.send(pcmS16le);
        }
      },
      async close() {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "CloseStream" }));
          socket.close();
        }
      },
    };
  }
}

function waitForOpen(socket: WebSocket): Promise<void> {
  if (socket.readyState === WebSocket.OPEN) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Deepgram connection timed out"));
    }, 10_000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Unable to open Deepgram streaming connection"));
    });
  });
}
