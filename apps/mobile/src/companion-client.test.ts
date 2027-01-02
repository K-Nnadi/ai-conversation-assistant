import { describe, expect, test } from "bun:test";
import {
  CompanionClient,
  type CompanionSocket,
  type ConnectionState,
} from "./companion-client";

class FakeSocket implements CompanionSocket {
  readyState = 0;
  sent: string[] = [];
  private listeners = new Map<
    string,
    Array<(event: { data?: unknown; code?: number; reason?: string }) => void>
  >();

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closeWith();
  }

  closeWith(code?: number, reason?: string): void {
    this.readyState = 3;
    this.emit("close", { code, reason });
  }

  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  open(): void {
    this.readyState = 1;
    this.emit("open", {});
  }

  message(data: unknown): void {
    this.emit("message", { data });
  }

  private emit(
    type: string,
    event: { data?: unknown; code?: number; reason?: string },
  ): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

describe("companion client", () => {
  test("subscribes without audio and resumes from the last cursor", async () => {
    const sockets: FakeSocket[] = [];
    const events: number[] = [];
    const statuses: ConnectionState[] = [];
    const client = new CompanionClient({
      token: "dev-token",
      sessionId: 1,
      lastSequence: 4,
      createSocket: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onEvent: (event) => {
        events.push(event.sequence);
      },
      onStatus: (status) => {
        statuses.push(status);
      },
    });

    client.start();
    const first = sockets[0];
    expect(first?.url).toContain("sessionId=1");
    expect(first?.url).toContain("lastAcknowledgedSequence=4");
    expect(first?.url).not.toContain("token=");
    expect(first?.url).not.toContain("dev-token");
    first?.open();
    expect(first?.sent[0]).toBe(JSON.stringify({ type: "auth", token: "dev-token" }));
    expect(statuses).not.toContain("connected");
    first?.message(
      JSON.stringify({
        sessionId: 1,
        eventId: "evt_5",
        sequence: 5,
        serverTimestamp: "2026-12-31T00:00:00.000Z",
        payload: {
          type: "transcript.final",
          segmentId: "seg_1",
          text: "Hello",
          startedAtMs: 0,
        },
      }),
    );
    first?.message(
      JSON.stringify({
        sessionId: 1,
        eventId: "evt_5",
        sequence: 5,
        serverTimestamp: "2026-12-31T00:00:00.000Z",
        payload: {
          type: "transcript.final",
          segmentId: "seg_1",
          text: "Hello",
          startedAtMs: 0,
        },
      }),
    );

    expect(events).toEqual([5]);
    expect(first?.sent.some((item) => item.includes("\"type\":\"audio\""))).toBe(
      false,
    );
    expect(client.cursor).toBe(5);
    expect(statuses).toContain("connected");

    first?.close();
    await Bun.sleep(800);
    const second = sockets[1];
    expect(second?.url).toContain("lastAcknowledgedSequence=5");
    expect(statuses).toContain("reconnecting");
    client.stop();
  });

  test("stops following when the local API rejects the socket", async () => {
    const sockets: FakeSocket[] = [];
    const statuses: ConnectionState[] = [];
    const client = new CompanionClient({
      token: "dev-token",
      sessionId: 1,
      createSocket: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onEvent: () => undefined,
      onStatus: (status) => {
        statuses.push(status);
      },
    });

    client.start();
    sockets[0]?.open();
    sockets[0]?.closeWith(4401, "unauthorized");
    await Bun.sleep(800);
    expect(statuses).toContain("unauthorized");
    expect(sockets).toHaveLength(1);
    client.stop();
  });
});
