import { afterEach, describe, expect, test } from "bun:test";
import { SessionClient } from "./session-client";

type Listener = (event: { data?: string; code?: number; reason?: string; wasClean?: boolean }) => void;

class FakeSocket {
  static instances: FakeSocket[] = [];
  readonly url: string;
  readyState = 0;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string | URL) {
    this.url = String(url);
    FakeSocket.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  send(): void {}

  close(): void {
    this.readyState = 3;
  }

  emit(type: string, event: { data?: string; code?: number; reason?: string; wasClean?: boolean } = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

const originalWebSocket = globalThis.WebSocket;
const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
const originalError = console.error;
const originalWarn = console.warn;

afterEach(() => {
  globalThis.WebSocket = originalWebSocket;
  globalThis.fetch = originalFetch;
  globalThis.window = originalWindow;
  console.error = originalError;
  console.warn = originalWarn;
  FakeSocket.instances = [];
});

describe("SessionClient overlay logging", () => {
  test("keeps invalid-event status and logs schema failures", async () => {
    const errors: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      errors.push(args);
    };
    console.warn = () => {};
    globalThis.window = {
      setTimeout: () => 1,
      clearTimeout: () => {},
    } as unknown as Window & typeof globalThis;
    globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/v1/auth/dev")) {
        return new Response(JSON.stringify({ token: "dev-token" }), { status: 200 });
      }
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    const statuses: string[] = [];
    const events: unknown[] = [];
    const client = new SessionClient(
      (event) => {
        events.push(event);
      },
      (status) => {
        statuses.push(status);
      },
    );

    await client.startExisting(7, {});
    const socket = FakeSocket.instances[0];
    expect(socket).toBeDefined();
    socket?.emit("message", {
      data: JSON.stringify({
        sessionId: "sess_old",
        eventId: "evt_1",
        sequence: 1,
        serverTimestamp: "2026-12-31T00:00:00.000Z",
        payload: {
          type: "transcript.final",
          segmentId: "seg-live",
          text: "secret transcript words",
          startedAtMs: 0,
          endedAtMs: 400,
        },
      }),
    });

    expect(statuses).toContain("invalid-event");
    expect(events).toEqual([]);
    const logged = JSON.stringify(errors);
    expect(logged).toContain("session event schema parse failed");
    expect(logged).toContain("sess_old");
    expect(logged).toContain("transcript.final");
    expect(logged).not.toContain("secret transcript words");
    expect(logged).not.toContain("dev-token");
    expect(socket?.url).toContain("token=dev-token");
  });
});
