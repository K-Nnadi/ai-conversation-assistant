import {
  clientRealtimeMessageSchema,
  resumeCursorSchema,
} from "@conversation-assistant/realtime-protocol";
import type { Server as HttpServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { loadConfig } from "../config";
import { verifyDevToken } from "../auth/dev-auth";
import type { SessionHub } from "../sessions/session-hub";

export function attachRealtime(server: HttpServer, sessions: SessionHub): void {
  const wss = new WebSocketServer({ server, path: "/v1/realtime" });

  wss.on("connection", (socket, request) => {
    void handleConnection(socket, request.url ?? "", sessions);
  });
}

async function handleConnection(
  socket: WebSocket,
  url: string,
  sessions: SessionHub,
): Promise<void> {
  try {
    const parsed = new URL(url, "http://127.0.0.1");
    const token = parsed.searchParams.get("token") ?? undefined;
    const cursor = resumeCursorSchema.parse({
      sessionId: parsed.searchParams.get("sessionId"),
      lastAcknowledgedSequence: Number(
        parsed.searchParams.get("lastAcknowledgedSequence") ?? 0,
      ),
    });
    const user = verifyDevToken(token, loadConfig().devAuthSecret);
    sessions.getSession(cursor.sessionId, user.id);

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

    socket.on("message", (raw) => {
      void (async () => {
        try {
          const message = clientRealtimeMessageSchema.parse(
            JSON.parse(String(raw)),
          );
          if (message.type === "audio") {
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
        } catch {
          send({
            sessionId: cursor.sessionId,
            eventId: "realtime-error",
            sequence: 0,
            serverTimestamp: new Date().toISOString(),
            payload: {
              type: "session.error",
              code: "invalid_realtime_message",
              message: "The realtime message could not be processed.",
            },
          });
        }
      })();
    });

    socket.on("close", () => {
      unsubscribe();
    });
  } catch {
    socket.close(4401, "unauthorized");
  }
}
