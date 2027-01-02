import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { WebSocket } from "ws";
import { issueDevToken } from "../auth/dev-auth";
import { SessionHub } from "../sessions/session-hub";
import { apiRateLimiter } from "../rate-limit";
import { attachRealtime } from "./attach-realtime";
import { MAX_AUDIO_FRAME_BYTES } from "./limits";

const AUTH_SECRET = "realtime-test-secret";
process.env.DEV_AUTH_SECRET = AUTH_SECRET;

const sessionConfig = {
  mode: "technical_qa" as const,
  history: "discard" as const,
  captureConsent: {
    systemAudio: true as const,
    microphone: false,
    acknowledgedAt: "2026-12-31T00:00:00.000Z",
  },
};

let server: Server | null = null;

afterEach(async () => {
  apiRateLimiter.reset();
  if (!server) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

describe("realtime attach auth", () => {
  test("authenticates from the first websocket message and keeps the token out of the URL", async () => {
    const hub = new SessionHub(null);
    const created = await hub.createSession("dev-user", "Dev", sessionConfig);
    const port = await listen(hub);
    const token = issueDevToken(
      { id: "dev-user", displayName: "Dev" },
      AUTH_SECRET,
    );

    const socket = new WebSocket(
      `ws://127.0.0.1:${port}/v1/realtime?sessionId=${created.id}&lastAcknowledgedSequence=0`,
    );
    const opened = await waitForOpen(socket);
    expect(opened.url).not.toContain("token=");
    socket.send(JSON.stringify({ type: "auth", token }));
    await Bun.sleep(50);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  test("closes 4401 when the session is missing from memory", async () => {
    const hub = new SessionHub(null);
    const port = await listen(hub);
    const token = issueDevToken(
      { id: "dev-user", displayName: "Dev" },
      AUTH_SECRET,
    );
    const socket = new WebSocket(
      `ws://127.0.0.1:${port}/v1/realtime?sessionId=9&lastAcknowledgedSequence=0`,
    );
    await waitForOpen(socket);
    socket.send(JSON.stringify({ type: "auth", token }));
    const closeCode = await waitForClose(socket);
    expect(closeCode).toBe(4401);
  });

  test("rejects a query-string token and a missing auth message", async () => {
    const hub = new SessionHub(null);
    const created = await hub.createSession("dev-user", "Dev", sessionConfig);
    const port = await listen(hub, 50);
    const token = issueDevToken(
      { id: "dev-user", displayName: "Dev" },
      AUTH_SECRET,
    );

    const querySocket = new WebSocket(
      `ws://127.0.0.1:${port}/v1/realtime?token=${encodeURIComponent(token)}&sessionId=${created.id}`,
    );
    await waitForOpen(querySocket);
    const queryClose = await waitForClose(querySocket);
    expect(queryClose).toBe(4401);

    const silentSocket = new WebSocket(
      `ws://127.0.0.1:${port}/v1/realtime?sessionId=${created.id}`,
    );
    await waitForOpen(silentSocket);
    const silentClose = await waitForClose(silentSocket);
    expect(silentClose).toBe(4401);
  });

  test("rejects an oversized audio frame", async () => {
    const hub = new SessionHub(null);
    const created = await hub.createSession("dev-user", "Dev", sessionConfig);
    const port = await listen(hub);
    const token = issueDevToken(
      { id: "dev-user", displayName: "Dev" },
      AUTH_SECRET,
    );
    const socket = new WebSocket(
      `ws://127.0.0.1:${port}/v1/realtime?sessionId=${created.id}&lastAcknowledgedSequence=0`,
    );
    const errors: string[] = [];
    socket.on("message", (raw) => {
      const parsed = JSON.parse(String(raw)) as {
        payload?: { type?: string; code?: string };
      };
      if (parsed.payload?.type === "session.error") {
        errors.push(parsed.payload.code ?? "");
      }
    });
    await waitForOpen(socket);
    socket.send(JSON.stringify({ type: "auth", token }));
    await Bun.sleep(40);
    socket.send(
      JSON.stringify({
        type: "audio",
        sequence: 1,
        payload: Buffer.from(new Uint8Array(MAX_AUDIO_FRAME_BYTES + 2)).toString(
          "base64",
        ),
      }),
    );
    await Bun.sleep(40);
    expect(errors).toContain("invalid_realtime_message");
    socket.close();
  });
});

async function listen(hub: SessionHub, authTimeoutMs?: number): Promise<number> {
  server = createServer();
  attachRealtime(server, hub, authTimeoutMs ? { authTimeoutMs } : undefined);
  await new Promise<void>((resolve) => {
    server?.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("expected a TCP address");
  }
  return address.port;
}

function waitForOpen(socket: WebSocket): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

function waitForClose(socket: WebSocket): Promise<number> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for close")), 1000);
    socket.once("close", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    socket.once("error", reject);
  });
}
