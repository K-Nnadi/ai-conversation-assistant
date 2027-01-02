import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { issueDevToken } from "../../api/src/auth/dev-auth";
import { attachRealtime } from "../../api/src/realtime/attach-realtime";
import { SessionHub } from "../../api/src/sessions/session-hub";
import { inspectIncomingSessionMessage } from "./session-log";
import { applySessionEvent, emptyTranscriptState } from "./transcript";

class FakeProvider {
  readonly name = "fake";
  readonly streaming = true;

  async start(options: {
    onChunk: (chunk: {
      kind: "partial" | "final";
      segmentId: string;
      text: string;
      startedAtMs: number;
      endedAtMs?: number;
    }) => void;
  }) {
    return {
      sendAudio: (pcm: Uint8Array) => {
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

const AUTH_SECRET = "realtime-test-secret";
process.env.DEV_AUTH_SECRET = AUTH_SECRET;
const sessionConfig = {
  mode: "technical_qa" as const,
  history: "save" as const,
  captureConsent: {
    systemAudio: true as const,
    microphone: false,
    acknowledgedAt: "2026-12-31T00:00:00.000Z",
  },
};

let server: Server | null = null;

afterEach(async () => {
  if (!server) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

describe("live overlay transcript path", () => {
  test("parses websocket transcript events and renders a final line", async () => {
    const hub = new SessionHub(
      null,
      () => new FakeProvider() as never,
      () => null,
    );
    const created = await hub.createSession("dev-user", "Dev", sessionConfig);
    const port = await listen(hub);
    const token = issueDevToken(
      { id: "dev-user", displayName: "Dev" },
      AUTH_SECRET,
    );

    const socket = new WebSocket(
      `ws://127.0.0.1:${port}/v1/realtime?sessionId=${created.id}&lastAcknowledgedSequence=0`,
    );
    const frames: string[] = [];
    let view = emptyTranscriptState;
    socket.addEventListener("message", (event) => {
      const raw = String(event.data);
      frames.push(raw);
      const inspection = inspectIncomingSessionMessage(raw);
      expect(inspection.ok).toBe(true);
      if (inspection.ok) {
        view = applySessionEvent(view, inspection.event);
        socket.send(JSON.stringify({ type: "ack", sequence: inspection.event.sequence }));
      }
    });

    await waitForOpen(socket);
    socket.send(JSON.stringify({ type: "auth", token }));
    await Bun.sleep(40);
    await hub.start(created.id, "dev-user");
    await hub.ingestAudio(
      created.id,
      "dev-user",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() => view.lines.length > 0);

    expect(frames.length).toBeGreaterThan(0);
    expect(view.lines).toEqual([
      { segmentId: "seg_live", text: "final words", final: true },
    ]);
    expect(hub.replay(created.id, "dev-user", 0).some((event) => event.payload.type === "transcript.final")).toBe(
      true,
    );
    socket.close();
  });
});

async function listen(hub: SessionHub): Promise<number> {
  server = createServer();
  attachRealtime(server, hub);
  await new Promise<void>((resolve) => {
    server?.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("expected a TCP address");
  }
  return address.port;
}

function waitForOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("websocket failed")));
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 500): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for live transcript");
    }
    await Bun.sleep(10);
  }
}
