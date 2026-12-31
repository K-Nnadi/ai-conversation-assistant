import { describe, expect, test } from "bun:test";
import type {
  TranscriptionProvider,
  TranscriptionSession,
  TranscriptionStartOptions,
} from "@conversation-assistant/ai";
import { SessionHub } from "./session-hub";

class FakeProvider implements TranscriptionProvider {
  readonly name = "fake";
  readonly streaming = true;
  lastOptions: TranscriptionStartOptions | null = null;

  async start(options: TranscriptionStartOptions): Promise<TranscriptionSession> {
    this.lastOptions = options;
    return {
      sendAudio: (pcm) => {
        if (pcm.byteLength > 0) {
          options.onChunk({
            kind: "partial",
            segmentId: "seg_live",
            text: "partial words",
            startedAtMs: 0,
          });
          options.onChunk({
            kind: "final",
            segmentId: "seg_live",
            text: "final words",
            startedAtMs: 0,
            endedAtMs: 100,
          });
        }
      },
      close: async () => undefined,
    };
  }
}

const config = {
  mode: "technical_qa" as const,
  history: "discard" as const,
  captureConsent: {
    systemAudio: true as const,
    microphone: false,
    acknowledgedAt: "2026-12-31T00:00:00.000Z",
  },
};

describe("session hub", () => {
  test("enforces start pause resume end transitions", async () => {
    const hub = new SessionHub(null, () => new FakeProvider());
    const created = await hub.createSession("user_1", "Dev", config);
    expect(created.status).toBe("idle");

    const started = await hub.start(created.id, "user_1");
    expect(started.status).toBe("capturing");

    const paused = await hub.pause(created.id, "user_1");
    expect(paused.status).toBe("paused");

    const resumed = await hub.resume(created.id, "user_1");
    expect(resumed.status).toBe("capturing");

    const ended = await hub.end(created.id, "user_1", false);
    expect(ended.status).toBe("ended");
  });

  test("emits ordered transcript events and resumes after a cursor", async () => {
    const provider = new FakeProvider();
    const hub = new SessionHub(null, () => provider);
    const created = await hub.createSession("user_1", "Dev", config);
    const received: number[] = [];
    hub.subscribe(created.id, "user_1", (event) => {
      received.push(event.sequence);
    });

    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );

    const replay = hub.replay(created.id, "user_1", 1);
    expect(replay.every((event) => event.sequence > 1)).toBe(true);
    expect(replay.some((event) => event.payload.type === "transcript.final")).toBe(
      true,
    );
    expect(received).toEqual([...received].sort((a, b) => a - b));
  });

  test("does not transcribe audio while paused", async () => {
    const hub = new SessionHub(null, () => new FakeProvider());
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.pause(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    const events = hub.replay(created.id, "user_1", 0);
    expect(events.some((event) => event.payload.type === "transcript.final")).toBe(
      false,
    );
  });
});
