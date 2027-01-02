import {
  authMessageSchema,
  clientRealtimeMessageSchema,
  resumeCursorSchema,
} from "@conversation-assistant/realtime-protocol";
import { redactNetworkUrl } from "@conversation-assistant/shared";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { loadConfig } from "../config";
import { verifyDevToken } from "../auth/dev-auth";
import { isLoopbackAddress } from "../auth/loopback";
import {
  RATE_LIMITS,
  RateLimitError,
  apiRateLimiter,
  enforceRateLimit,
} from "../rate-limit";
import type { SessionHub } from "../sessions/session-hub";
import {
  MAX_AUDIO_FRAME_BYTES,
  MAX_AUDIO_PAYLOAD_CHARS,
  MAX_WEBSOCKET_PAYLOAD_BYTES,
} from "./limits";
import { decodeBase64Pcm } from "@conversation-assistant/ai";

const REALTIME_AUTH_TIMEOUT_MS = 5_000;

export function attachRealtime(
  server: HttpServer,
  sessions: SessionHub,
  options?: { authTimeoutMs?: number },
): void {
  const wss = new WebSocketServer({
    server,
    path: "/v1/realtime",
    maxPayload: MAX_WEBSOCKET_PAYLOAD_BYTES,
  });
  const authTimeoutMs = options?.authTimeoutMs ?? REALTIME_AUTH_TIMEOUT_MS;

  wss.on("connection", (socket, request) => {
    const inbox = createSocketInbox(socket);
    void handleConnection(socket, request, sessions, authTimeoutMs, inbox);
  });
}

async function handleConnection(
  socket: WebSocket,
  request: IncomingMessage,
  sessions: SessionHub,
  authTimeoutMs: number,
  inbox: ReturnType<typeof createSocketInbox>,
): Promise<void> {
  const remoteAddress = request.socket.remoteAddress ?? "";
  let reservedUser: string | null = null;
  let reservedIp = false;
  try {
    if (!isLoopbackAddress(remoteAddress)) {
      throw new Error("realtime is local-only");
    }
    enforceRateLimit(
      `ws-connect:${remoteAddress || "loopback"}`,
      RATE_LIMITS.websocketConnect.limit,
      RATE_LIMITS.websocketConnect.windowMs,
    );
    const parsed = new URL(request.url ?? "", "http://127.0.0.1");
    logRealtimeConnect(parsed);
    const cursor = resumeCursorSchema.parse({
      sessionId: parsed.searchParams.get("sessionId"),
      lastAcknowledgedSequence: Number(
        parsed.searchParams.get("lastAcknowledgedSequence") ?? 0,
      ),
    });
    const token = await inbox.readAuthToken(authTimeoutMs);
    const user = verifyDevToken(token, loadConfig().devAuthSecret);
    sessions.getSession(cursor.sessionId, user.id);

    apiRateLimiter.acquire(
      `ws-user:${user.id}`,
      RATE_LIMITS.websocketPerUser,
    );
    reservedUser = user.id;
    apiRateLimiter.acquire(
      `ws-ip:${remoteAddress || "loopback"}`,
      RATE_LIMITS.websocketPerIp,
    );
    reservedIp = true;

    const send = (payload: unknown) => {
      if (socket.readyState === socket.OPEN) {
        socket.send(JSON.stringify(payload));
      }
    };

    for (const event of sessions.replay(
      cursor.sessionId,
      user.id,
      cursor.lastAcknowledgedSequence,
    )) {
      send(event);
    }

    const unsubscribe = sessions.subscribe(
      cursor.sessionId,
      user.id,
      (event) => send(event),
    );

    inbox.onMessage((raw) => {
      void (async () => {
        try {
          if (raw.length > MAX_WEBSOCKET_PAYLOAD_BYTES) {
            throw new Error("realtime message too large");
          }
          const message = clientRealtimeMessageSchema.parse(JSON.parse(raw));
          if (message.type === "audio") {
            if (message.payload.length > MAX_AUDIO_PAYLOAD_CHARS) {
              throw new Error("audio frame too large");
            }
            const pcm = decodeBase64Pcm(message.payload);
            if (pcm.byteLength === 0 || pcm.byteLength > MAX_AUDIO_FRAME_BYTES) {
              throw new Error("audio frame too large");
            }
            enforceRateLimit(
              `ws-audio:${user.id}:${cursor.sessionId}`,
              RATE_LIMITS.websocketAudio.limit,
              RATE_LIMITS.websocketAudio.windowMs,
            );
            await sessions.ingestAudio(
              cursor.sessionId,
              user.id,
              message.sequence,
              message.payload,
            );
          } else if (message.type === "resume") {
            for (const event of sessions.replay(
              cursor.sessionId,
              user.id,
              message.lastAcknowledgedSequence,
            )) {
              send(event);
            }
          }
        } catch (error) {
          send({
            sessionId: cursor.sessionId,
            eventId: "realtime-error",
            sequence: 0,
            serverTimestamp: new Date().toISOString(),
            payload: {
              type: "session.error",
              code:
                error instanceof RateLimitError
                  ? "rate_limited"
                  : "invalid_realtime_message",
              message:
                error instanceof RateLimitError
                  ? error.message
                  : "The realtime message could not be processed.",
            },
          });
        }
      })();
    });

    socket.on("close", () => {
      inbox.dispose();
      unsubscribe();
      if (reservedUser) {
        apiRateLimiter.release(`ws-user:${reservedUser}`);
      }
      if (reservedIp) {
        apiRateLimiter.release(`ws-ip:${remoteAddress || "loopback"}`);
      }
    });
  } catch {
    inbox.dispose();
    try {
      enforceRateLimit(
        `ws-auth-fail:${remoteAddress || "loopback"}`,
        RATE_LIMITS.websocketAuthFail.limit,
        RATE_LIMITS.websocketAuthFail.windowMs,
      );
    } catch {
      // Already over the failure budget.
    }
    if (reservedUser) {
      apiRateLimiter.release(`ws-user:${reservedUser}`);
    }
    if (reservedIp) {
      apiRateLimiter.release(`ws-ip:${remoteAddress || "loopback"}`);
    }
    socket.close(4401, "unauthorized");
  }
}

function logRealtimeConnect(url: URL): void {
  const mode = loadConfig().networkDetails;
  console.info(
    `[api] realtime connect ${redactNetworkUrl(`${url.pathname}${url.search}`, mode)}`,
  );
}

function createSocketInbox(socket: WebSocket): {
  readAuthToken: (timeoutMs: number) => Promise<string>;
  onMessage: (handler: (raw: string) => void) => void;
  dispose: () => void;
} {
  const queued: string[] = [];
  let handler: ((raw: string) => void) | null = null;
  let waiter: ((raw: string) => void) | null = null;
  let closed = false;
  let closeWaiter: (() => void) | null = null;

  const onSocketMessage = (raw: unknown) => {
    const text = String(raw);
    if (handler) {
      handler(text);
      return;
    }
    if (waiter) {
      const resolve = waiter;
      waiter = null;
      resolve(text);
      return;
    }
    queued.push(text);
  };

  const onSocketClose = () => {
    closed = true;
    closeWaiter?.();
  };

  socket.on("message", onSocketMessage);
  socket.on("close", onSocketClose);

  return {
    async readAuthToken(timeoutMs: number): Promise<string> {
      const raw = await readNextMessage(timeoutMs);
      const parsed = authMessageSchema.parse(JSON.parse(raw));
      return parsed.token;
    },
    onMessage(nextHandler) {
      handler = nextHandler;
      while (queued.length > 0) {
        const next = queued.shift();
        if (next) {
          nextHandler(next);
        }
      }
    },
    dispose() {
      socket.off("message", onSocketMessage);
      socket.off("close", onSocketClose);
    },
  };

  function readNextMessage(timeoutMs: number): Promise<string> {
    const queuedMessage = queued.shift();
    if (queuedMessage !== undefined) {
      return Promise.resolve(queuedMessage);
    }
    if (closed) {
      return Promise.reject(new Error("socket closed before auth"));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiter = null;
        closeWaiter = null;
        reject(new Error("realtime auth timed out"));
      }, timeoutMs);
      waiter = (raw) => {
        clearTimeout(timer);
        closeWaiter = null;
        resolve(raw);
      };
      closeWaiter = () => {
        clearTimeout(timer);
        waiter = null;
        reject(new Error("socket closed before auth"));
      };
    });
  }
}
