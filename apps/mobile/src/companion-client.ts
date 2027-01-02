import {
  sessionEventEnvelopeSchema,
  type SessionEventEnvelope,
} from "@conversation-assistant/realtime-protocol";
import { websocketUrl } from "./config";

export type ConnectionState =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline"
  | "unauthorized";

export interface CompanionSocket {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void;
}

export interface CompanionClientOptions {
  token: string;
  sessionId: number;
  lastSequence?: number;
  createSocket?: (url: string) => CompanionSocket;
  onEvent: (event: SessionEventEnvelope) => void;
  onStatus: (status: ConnectionState) => void;
  persistCursor?: (sequence: number) => void;
  fetchMissedEvents?: (afterSequence: number) => Promise<unknown[]>;
}

const OPEN = 1;

export class CompanionClient {
  private token: string;
  private sessionId: number;
  private lastSequence: number;
  private socket: CompanionSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private authTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private failedConnects = 0;
  private createSocket: (url: string) => CompanionSocket;
  private onEvent: (event: SessionEventEnvelope) => void;
  private onStatus: (status: ConnectionState) => void;
  private persistCursor?: (sequence: number) => void;
  private fetchMissedEvents?: (afterSequence: number) => Promise<unknown[]>;

  constructor(options: CompanionClientOptions) {
    this.token = options.token;
    this.sessionId = options.sessionId;
    this.lastSequence = options.lastSequence ?? 0;
    this.createSocket =
      options.createSocket ??
      ((url) => new WebSocket(url) as unknown as CompanionSocket);
    this.onEvent = options.onEvent;
    this.onStatus = options.onStatus;
    this.persistCursor = options.persistCursor;
    this.fetchMissedEvents = options.fetchMissedEvents;
  }

  get cursor(): number {
    return this.lastSequence;
  }

  start(): void {
    this.closed = false;
    this.connect();
  }

  stop(): void {
    this.closed = true;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    this.onStatus("idle");
  }

  async catchUp(): Promise<void> {
    const events = this.fetchMissedEvents
      ? await this.fetchMissedEvents(this.lastSequence)
      : [];
    for (const raw of events) {
      this.handleEvent(raw, false);
    }
    if (this.socket?.readyState === OPEN) {
      this.socket.send(
        JSON.stringify({
          type: "resume",
          lastAcknowledgedSequence: this.lastSequence,
        }),
      );
    }
  }

  private connect(): void {
    if (this.closed) {
      return;
    }
    const previous = this.socket;
    this.socket = null;
    previous?.close();
    const url = new URL(websocketUrl());
    url.searchParams.set("sessionId", String(this.sessionId));
    url.searchParams.set(
      "lastAcknowledgedSequence",
      String(this.lastSequence),
    );
    const socket = this.createSocket(url.toString());
    this.socket = socket;
    this.onStatus(this.lastSequence > 0 ? "reconnecting" : "connecting");
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "auth", token: this.token }));
      this.clearAuthTimer();
      this.authTimer = setTimeout(() => {
        if (this.closed || this.socket !== socket || socket.readyState !== OPEN) {
          return;
        }
        this.failedConnects = 0;
        this.onStatus("connected");
      }, 350);
    });
    socket.addEventListener("message", (event) => {
      this.handleEvent(event.data, true);
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.clearAuthTimer();
      if (this.closed) {
        this.onStatus("offline");
        return;
      }
      if (event.code === 4401) {
        this.closed = true;
        this.onStatus("unauthorized");
        return;
      }
      this.failedConnects += 1;
      this.onStatus(this.failedConnects >= 2 ? "offline" : "reconnecting");
      this.reconnectTimer = setTimeout(() => this.connect(), 750);
    });
    socket.addEventListener("error", () => {
      if (this.closed) {
        return;
      }
      this.onStatus(this.failedConnects >= 1 ? "offline" : "reconnecting");
    });
  }

  private handleEvent(raw: unknown, fromSocket: boolean): void {
    try {
      const parsed = sessionEventEnvelopeSchema.parse(
        typeof raw === "string" ? JSON.parse(raw) : raw,
      );
      if (fromSocket) {
        this.failedConnects = 0;
        this.clearAuthTimer();
        this.onStatus("connected");
      }
      if (parsed.sequence > 0 && parsed.sequence <= this.lastSequence) {
        return;
      }
      this.onEvent(parsed);
      if (parsed.sequence > 0) {
        this.lastSequence = Math.max(this.lastSequence, parsed.sequence);
        this.persistCursor?.(this.lastSequence);
        if (this.socket?.readyState === OPEN) {
          this.socket.send(
            JSON.stringify({ type: "ack", sequence: this.lastSequence }),
          );
        }
      }
    } catch {
      if (fromSocket) {
        this.onStatus("reconnecting");
      }
    }
  }

  private clearAuthTimer(): void {
    if (this.authTimer !== null) {
      clearTimeout(this.authTimer);
      this.authTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearAuthTimer();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
