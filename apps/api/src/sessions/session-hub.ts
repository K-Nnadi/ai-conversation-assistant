import {
  decodeBase64Pcm,
  selectTranscriptionProvider,
  type TranscriptionProvider,
  type TranscriptionSession,
} from "@conversation-assistant/ai";
import {
  shouldPersistEvent,
  type SessionEventEnvelope,
  type SessionEventPayload,
} from "@conversation-assistant/realtime-protocol";
import {
  audioMsFromPcm16leBytes,
  sessionConfigSchema,
  TRANSCRIPT_SAMPLE_RATE,
  transitionSession,
  type SessionConfig,
  type SessionStatus,
} from "@conversation-assistant/shared";
import { randomUUID } from "node:crypto";
import type { DataSource } from "typeorm";
import {
  discardHistory,
  persistEvent,
  persistSession,
  persistUsage,
  persistUser,
} from "../db/persist";
import { SessionEventLog } from "./event-log";

export interface LiveSession {
  id: string;
  userId: string;
  status: SessionStatus;
  config: SessionConfig;
  createdAt: string;
  startedAt: Date | null;
  endedAt: Date | null;
  audioMs: number;
  transcriptionUnits: number;
  lastAudioSequence: number;
}

type Listener = (event: SessionEventEnvelope) => void;

interface RuntimeSession extends LiveSession {
  log: SessionEventLog;
  listeners: Set<Listener>;
  transcription: TranscriptionSession | null;
  lastUsageEmitMs: number;
}

export class SessionHub {
  private readonly sessions = new Map<string, RuntimeSession>();

  constructor(
    private readonly dataSource: DataSource | null,
    private readonly providerFactory: () => TranscriptionProvider = selectTranscriptionProvider,
  ) {}

  async createSession(
    userId: string,
    displayName: string,
    rawConfig: unknown,
  ): Promise<LiveSession> {
    const config = sessionConfigSchema.parse(rawConfig);
    const session: RuntimeSession = {
      id: randomUUID(),
      userId,
      status: "idle",
      config,
      createdAt: new Date().toISOString(),
      startedAt: null,
      endedAt: null,
      audioMs: 0,
      transcriptionUnits: 0,
      lastAudioSequence: 0,
      log: new SessionEventLog(""),
      listeners: new Set(),
      transcription: null,
      lastUsageEmitMs: 0,
    };
    session.log = new SessionEventLog(session.id);
    this.sessions.set(session.id, session);
    await this.persistUser(userId, displayName);
    await this.persistSession(session);
    return this.publicSession(session);
  }

  getSession(sessionId: string, userId: string): LiveSession {
    return this.publicSession(this.requireOwned(sessionId, userId));
  }

  async start(sessionId: string, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    session.status = transitionSession(session.status, "capturing");
    try {
      await this.ensureTranscription(session);
    } catch (error) {
      session.status = "error";
      await this.persistSession(session);
      throw error;
    }
    session.startedAt = new Date();
    this.publish(session, {
      type: "session.started",
      mode: session.config.mode,
      status: "capturing",
    });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async pause(sessionId: string, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    session.status = transitionSession(session.status, "paused");
    this.publish(session, { type: "session.paused", status: "paused" });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async resume(sessionId: string, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    session.status = transitionSession(session.status, "capturing");
    this.publish(session, { type: "session.resumed", status: "capturing" });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async end(
    sessionId: string,
    userId: string,
    retainHistory = sessionRetain(this.sessions.get(sessionId)?.config),
  ): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    if (session.status === "idle") {
      session.status = "ended";
    } else if (session.status !== "ended") {
      session.status = transitionSession(session.status, "ended");
    }
    session.endedAt = new Date();
    if (session.transcription) {
      await session.transcription.close();
      session.transcription = null;
    }
    this.publish(session, {
      type: "session.ended",
      status: "ended",
      retainHistory,
    });
    await this.persistSession(session, { retainHistory });
    if (!retainHistory) {
      await this.discardHistory(session.id);
    }
    return this.publicSession(session);
  }

  subscribe(
    sessionId: string,
    userId: string,
    listener: Listener,
  ): () => void {
    const session = this.requireOwned(sessionId, userId);
    session.listeners.add(listener);
    return () => {
      session.listeners.delete(listener);
    };
  }

  replay(
    sessionId: string,
    userId: string,
    lastAcknowledgedSequence: number,
  ): SessionEventEnvelope[] {
    const session = this.requireOwned(sessionId, userId);
    return session.log.replayAfter(lastAcknowledgedSequence);
  }

  async ingestAudio(
    sessionId: string,
    userId: string,
    sequence: number,
    payload: string,
  ): Promise<void> {
    const session = this.requireOwned(sessionId, userId);
    if (session.status !== "capturing") {
      return;
    }
    if (sequence <= session.lastAudioSequence) {
      return;
    }
    session.lastAudioSequence = sequence;
    const pcm = decodeBase64Pcm(payload);
    session.audioMs += audioMsFromPcm16leBytes(pcm.byteLength);
    session.transcriptionUnits = Math.ceil(session.audioMs / 1000);
    await session.transcription?.sendAudio(pcm);
    if (session.audioMs - session.lastUsageEmitMs >= 1000) {
      session.lastUsageEmitMs = session.audioMs;
      this.publish(session, {
        type: "session.usage.updated",
        audioMs: Math.round(session.audioMs),
        transcriptionUnits: session.transcriptionUnits,
        translationUnits: 0,
        answerTokens: 0,
      });
      await this.persistUsage(session);
    }
  }

  private async ensureTranscription(session: RuntimeSession): Promise<void> {
    if (session.transcription) {
      return;
    }
    try {
      const provider = this.providerFactory();
      session.transcription = await provider.start({
        sampleRate: TRANSCRIPT_SAMPLE_RATE,
        language: session.config.sourceLanguage,
        onChunk: (chunk) => {
          if (session.status !== "capturing" && chunk.kind === "partial") {
            return;
          }
          this.publish(session, {
            type: chunk.kind === "final" ? "transcript.final" : "transcript.partial",
            segmentId: chunk.segmentId,
            text: chunk.text,
            language: chunk.language,
            startedAtMs: chunk.startedAtMs,
            endedAtMs: chunk.endedAtMs,
          });
        },
        onError: (error) => {
          this.publish(session, {
            type: "session.error",
            code: "transcription_error",
            message: error.message,
          });
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Transcription provider is unavailable";
      this.publish(session, {
        type: "session.error",
        code: "transcription_unavailable",
        message,
      });
      throw error;
    }
  }

  private publish(session: RuntimeSession, payload: SessionEventPayload): void {
    const event = session.log.append(payload);
    for (const listener of session.listeners) {
      listener(event);
    }
    if (session.config.history === "save" && shouldPersistEvent(payload.type)) {
      void this.persistEvent(session, event);
    }
  }

  private requireOwned(sessionId: string, userId: string): RuntimeSession {
    const session = this.sessions.get(sessionId);
    if (!session || session.userId !== userId) {
      throw new Error("Session not found");
    }
    return session;
  }

  private publicSession(session: RuntimeSession): LiveSession {
    return {
      id: session.id,
      userId: session.userId,
      status: session.status,
      config: session.config,
      createdAt: session.createdAt,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      audioMs: session.audioMs,
      transcriptionUnits: session.transcriptionUnits,
      lastAudioSequence: session.lastAudioSequence,
    };
  }

  private async persistUser(userId: string, displayName: string): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    await persistUser(this.dataSource, userId, displayName);
  }

  private async persistSession(
    session: RuntimeSession,
    extra?: { retainHistory?: boolean },
  ): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    await persistSession(
      this.dataSource,
      session,
      extra?.retainHistory ?? session.config.history === "save",
    );
  }

  private async persistEvent(
    session: RuntimeSession,
    event: SessionEventEnvelope,
  ): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    await persistEvent(this.dataSource, event);
  }

  private async persistUsage(session: RuntimeSession): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    await persistUsage(
      this.dataSource,
      session.id,
      Math.round(session.audioMs),
      session.transcriptionUnits,
    );
  }

  private async discardHistory(sessionId: string): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    await discardHistory(this.dataSource, sessionId);
  }
}

function sessionRetain(config: SessionConfig | undefined): boolean {
  return config?.history === "save";
}
