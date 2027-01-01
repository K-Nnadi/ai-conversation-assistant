import {
  AUDIO_UPLINK_QUEUE_LIMIT,
  type SessionEventEnvelope,
} from "@conversation-assistant/realtime-protocol";
import type { SessionConfig } from "@conversation-assistant/shared";
import {
  displayNetworkUrl,
  inspectIncomingSessionMessage,
  logDesktopError,
  logDesktopInfo,
  logDesktopWarning,
  logIncomingSessionFailure,
} from "./session-log";

const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001";

export interface LiveSessionHandle {
  sessionId: number;
  token: string;
}

interface PendingAudio {
  sequence: number;
  payload: string;
}

export class SessionClient {
  private token: string | null = null;
  private socket: WebSocket | null = null;
  private sessionId: number | null = null;
  private lastSequence = 0;
  private audioSequence = 0;
  private pending: PendingAudio[] = [];
  private reconnectTimer: number | null = null;
  private closed = false;
  private onEvent: (event: SessionEventEnvelope) => void;
  private onStatus: (status: string) => void;

  constructor(
    onEvent: (event: SessionEventEnvelope) => void,
    onStatus: (status: string) => void,
  ) {
    this.onEvent = onEvent;
    this.onStatus = onStatus;
  }

  async login(): Promise<void> {
    const response = await fetch(`${API_URL}/v1/auth/dev`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Desktop overlay" }),
    });
    if (!response.ok) {
      throw new Error("Unable to sign in to the local API");
    }
    const body = (await response.json()) as { token: string };
    this.token = body.token;
  }

  async createAndStart(config: SessionConfig): Promise<number> {
    if (!this.token) {
      await this.login();
    }
    const created = await this.request<{ id: number }>("/v1/sessions", {
      method: "POST",
      body: JSON.stringify(config),
    });
    return this.startExisting(created.id, {
      captureConsent: config.captureConsent,
      audioDeviceId: config.audioDeviceId,
      proceedWithoutFailedSources: config.proceedWithoutFailedSources,
      proceedWithoutContext: config.proceedWithoutContext,
    });
  }

  async startExisting(
    sessionId: number,
    startBody: Record<string, unknown>,
  ): Promise<number> {
    if (!this.token) {
      await this.login();
    }
    this.sessionId = sessionId;
    this.closed = false;
    this.lastSequence = 0;
    this.audioSequence = 0;
    this.connect();
    await this.request(`/v1/sessions/${sessionId}/start`, {
      method: "POST",
      body: JSON.stringify(startBody),
    });
    return sessionId;
  }

  async pause(): Promise<void> {
    if (!this.sessionId) {
      return;
    }
    await this.request(`/v1/sessions/${this.sessionId}/pause`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async resume(): Promise<void> {
    if (!this.sessionId) {
      return;
    }
    await this.request(`/v1/sessions/${this.sessionId}/resume`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (this.socket?.readyState !== WebSocket.OPEN) {
      this.connect();
    }
  }

  async reply(answerStyle?: "talking_points" | "full_response"): Promise<void> {
    if (!this.sessionId) {
      throw new Error("Start a session before requesting a reply");
    }
    await this.request(`/v1/sessions/${this.sessionId}/reply`, {
      method: "POST",
      body: JSON.stringify(answerStyle ? { answerStyle } : {}),
    });
  }

  async setAnswerStyle(answerStyle: "talking_points" | "full_response"): Promise<void> {
    if (!this.sessionId) {
      return;
    }
    await this.request(`/v1/sessions/${this.sessionId}/answer-style`, {
      method: "POST",
      body: JSON.stringify({ answerStyle }),
    });
  }

  async end(retainHistory: boolean): Promise<void> {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sessionId) {
      try {
        await this.request(`/v1/sessions/${this.sessionId}/end`, {
          method: "POST",
          body: JSON.stringify({ retainHistory }),
        });
      } catch (error) {
        logDesktopError("session end request failed", {
          sessionId: this.sessionId,
          error,
        });
        // Capture still needs to stop even if the API is already gone.
      }
    }
    this.socket?.close();
    this.socket = null;
    this.sessionId = null;
    this.pending = [];
  }

  sendPcm(pcmBase64: string): void {
    this.audioSequence += 1;
    this.pending.push({ sequence: this.audioSequence, payload: pcmBase64 });
    if (this.pending.length > AUDIO_UPLINK_QUEUE_LIMIT) {
      this.pending.shift();
    }
    this.flush();
  }

  acknowledge(sequence: number): void {
    this.lastSequence = Math.max(this.lastSequence, sequence);
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: "ack", sequence: this.lastSequence }));
    }
  }

  private connect(): void {
    if (!this.token || !this.sessionId || this.closed) {
      return;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const previous = this.socket;
    this.socket = null;
    previous?.close();
    const url = new URL("/v1/realtime", API_URL.replace("http", "ws"));
    url.searchParams.set("sessionId", String(this.sessionId));
    url.searchParams.set(
      "lastAcknowledgedSequence",
      String(this.lastSequence),
    );
    const socket = new WebSocket(url);
    this.socket = socket;
    this.onStatus("connecting");
    logDesktopInfo("websocket connecting", { url: displayNetworkUrl(url.toString()) });
    socket.addEventListener("open", () => {
      if (this.socket !== socket) {
        return;
      }
      if (!this.token) {
        socket.close();
        return;
      }
      socket.send(JSON.stringify({ type: "auth", token: this.token }));
      this.onStatus("connected");
      this.flush();
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) {
        return;
      }
      const inspection = inspectIncomingSessionMessage(String(event.data));
      if (!inspection.ok) {
        logIncomingSessionFailure(inspection);
        this.onStatus("invalid-event");
        return;
      }
      this.onEvent(inspection.event);
      if (inspection.event.sequence > 0) {
        this.acknowledge(inspection.event.sequence);
      }
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) {
        return;
      }
      logDesktopWarning("websocket closed", {
        sessionId: this.sessionId,
        code: event.code,
        reason: event.reason,
        wasClean: event.wasClean,
        reconnecting: !this.closed,
      });
      if (this.closed) {
        this.onStatus("closed");
        return;
      }
      if (event.code === 4401) {
        this.onStatus("unauthorized");
        return;
      }
      this.onStatus("reconnecting");
      this.reconnectTimer = window.setTimeout(() => this.connect(), 750);
    });
    socket.addEventListener("error", () => {
      if (this.socket !== socket) {
        return;
      }
      logDesktopError("websocket error", {
        sessionId: this.sessionId,
        readyState: socket.readyState,
      });
      this.onStatus("socket-error");
    });
  }

  private flush(): void {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return;
    }
    while (this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) {
        break;
      }
      this.socket.send(
        JSON.stringify({
          type: "audio",
          sequence: next.sequence,
          payload: next.payload,
        }),
      );
    }
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    if (!this.token) {
      await this.login();
    }
    const response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.token}`,
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(await readApiError(response));
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }
}

async function readApiError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { message?: string | string[] };
    if (typeof parsed.message === "string") {
      return parsed.message;
    }
    if (Array.isArray(parsed.message)) {
      return parsed.message.join(" ");
    }
  } catch {
    // Fall through to the raw body.
  }
  return text || `API request failed: ${response.status}`;
}
