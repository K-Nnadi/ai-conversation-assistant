import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeBase64Pcm } from "./pcm";
import {
  TranscriptionUnavailableError,
  type TranscriptionProvider,
  type TranscriptionSession,
  type TranscriptionStartOptions,
} from "./types";

export class WindowsSpeechTranscriptionProvider implements TranscriptionProvider {
  readonly name = "windows-speech";
  readonly streaming = true;

  constructor(private readonly helperPath = defaultHelperPath()) {}

  async start(
    options: TranscriptionStartOptions,
  ): Promise<TranscriptionSession> {
    if (process.platform !== "win32") {
      throw new TranscriptionUnavailableError(
        "Windows speech recognition is only available on Windows.",
      );
    }
    if (!existsSync(this.helperPath)) {
      throw new TranscriptionUnavailableError(
        "Windows speech helper is missing from the API package.",
      );
    }

    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", this.helperPath],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    await waitForReady(child, options);

    let buffer = "";
    let segmentId = randomUUID();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) {
          continue;
        }
        try {
          const parsed = JSON.parse(line) as {
            type?: string;
            text?: string;
            startedAtMs?: number;
            message?: string;
          };
          if (parsed.type === "error") {
            options.onError(
              new Error(parsed.message ?? "Windows speech recognition failed"),
            );
            continue;
          }
          const text = parsed.text?.trim() ?? "";
          if (!text) {
            continue;
          }
          if (parsed.type === "partial") {
            options.onChunk({
              kind: "partial",
              segmentId,
              text,
              language: "en",
              startedAtMs: parsed.startedAtMs ?? 0,
            });
          } else if (parsed.type === "final") {
            options.onChunk({
              kind: "final",
              segmentId,
              text,
              language: "en",
              startedAtMs: parsed.startedAtMs ?? 0,
              endedAtMs: parsed.startedAtMs,
            });
            segmentId = randomUUID();
          }
        } catch (error) {
          options.onError(
            error instanceof Error
              ? error
              : new Error("Windows speech helper returned invalid output"),
          );
        }
      }
    });

    child.on("exit", (code) => {
      if (code && code !== 0) {
        options.onError(
          new Error("Windows speech recognition stopped unexpectedly"),
        );
      }
    });

    return {
      sendAudio(pcmS16le: Uint8Array) {
        if (!child.stdin.writable) {
          return;
        }
        child.stdin.write(
          `${JSON.stringify({ type: "audio", pcm: encodeBase64Pcm(pcmS16le) })}\n`,
        );
      },
      async close() {
        if (child.stdin.writable) {
          child.stdin.write(`${JSON.stringify({ type: "stop" })}\n`);
          child.stdin.end();
        }
        await waitForExit(child);
      },
    };
  }
}

function defaultHelperPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "../../../apps/api/helpers/windows-speech.ps1");
}

function waitForReady(
  child: ChildProcessWithoutNullStreams,
  options: TranscriptionStartOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(
        new TranscriptionUnavailableError(
          "Windows speech recognition did not start in time.",
        ),
      );
    }, 15_000);

    let buffer = "";
    const onData = (chunk: Buffer | string) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) {
          continue;
        }
        try {
          const parsed = JSON.parse(line) as { type?: string; message?: string };
          if (parsed.type === "ready") {
            clearTimeout(timer);
            child.stdout.off("data", onData);
            resolve();
            return;
          }
          if (parsed.type === "error") {
            clearTimeout(timer);
            child.kill();
            reject(
              new TranscriptionUnavailableError(
                parsed.message ?? "Windows speech recognition is unavailable.",
              ),
            );
            return;
          }
        } catch {
          // Keep waiting for a JSON ready line.
        }
      }
    };

    child.stdout.on("data", onData);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      if (code && code !== 0) {
        clearTimeout(timer);
        reject(
          new TranscriptionUnavailableError(
            "Windows speech recognition failed to start.",
          ),
        );
      }
    });
    child.stderr.on("data", () => {
      options.onError(
        new Error("Windows speech helper reported a startup problem"),
      );
    });
  });
}

function waitForExit(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill();
      resolve();
    }, 3000);
    child.on("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
