import {
  ANSWER_KEY_REQUIRED_MESSAGE,
  decodeBase64Pcm,
  detectQuestion,
  selectAnswerProvider,
  selectTranscriptionProvider,
  type AnswerProvider,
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
import { EntitlementService } from "../billing/entitlement-service";
import { MemoryEntitlementStore } from "../billing/entitlement-store";
import { ALLOWANCE_EXHAUSTED_MESSAGE } from "../billing/plans";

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
  answerTokens: number;
  entitlementMs: number;
  lastAudioSequence: number;
}

type Listener = (event: SessionEventEnvelope) => void;

interface RuntimeSession extends LiveSession {
  log: SessionEventLog;
  listeners: Set<Listener>;
  transcription: TranscriptionSession | null;
  lastUsageEmitMs: number;
  lastFinalText: string | null;
  recentFinals: string[];
  answerAbort: AbortController | null;
  answerGeneration: number;
}

export class SessionHub {
  private readonly sessions = new Map<string, RuntimeSession>();

  constructor(
    private readonly dataSource: DataSource | null,
    private readonly providerFactory: () => TranscriptionProvider = selectTranscriptionProvider,
    private readonly answerProviderFactory: () => AnswerProvider | null = selectAnswerProvider,
    private readonly entitlements: EntitlementService = new EntitlementService(
      new MemoryEntitlementStore(),
    ),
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
      answerTokens: 0,
      entitlementMs: 0,
      lastAudioSequence: 0,
      log: new SessionEventLog(""),
      listeners: new Set(),
      transcription: null,
      lastUsageEmitMs: 0,
      lastFinalText: null,
      recentFinals: [],
      answerAbort: null,
      answerGeneration: 0,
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
    await this.entitlements.assertCanStart(session.userId);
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
    this.stopAnswerGeneration(session);
    this.publish(session, { type: "session.paused", status: "paused" });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async resume(sessionId: string, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    await this.entitlements.assertCanStart(session.userId);
    session.status = transitionSession(session.status, "capturing");
    this.publish(session, { type: "session.resumed", status: "capturing" });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async requestReply(sessionId: string, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    if (session.status !== "capturing") {
      throw new Error("Replies can only be generated while the session is capturing");
    }
    const latest = session.lastFinalText?.trim();
    if (!latest) {
      throw new Error("No transcript is available to reply to yet");
    }
    await this.generateAnswer(session, latest, true, 1);
    return this.publicSession(session);
  }

  async end(
    sessionId: string,
    userId: string,
    retainHistory = sessionRetain(this.sessions.get(sessionId)?.config),
  ): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    this.stopAnswerGeneration(session);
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
    const chunkMs = audioMsFromPcm16leBytes(pcm.byteLength);
    const usage = await this.entitlements.consume(session.userId, chunkMs);
    session.audioMs += usage.meteredAudioMs;
    session.entitlementMs += usage.chargedEntitlementMs;
    session.transcriptionUnits = Math.ceil(session.audioMs / 1000);
    if (usage.chargedEntitlementMs > 0) {
      await session.transcription?.sendAudio(pcm);
    }
    if (session.audioMs - session.lastUsageEmitMs >= 1000 || usage.exhausted) {
      session.lastUsageEmitMs = session.audioMs;
      this.emitUsage(session);
      await this.persistUsage(session);
    }
    if (usage.exhausted) {
      await this.stopForAllowance(session);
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
          if (chunk.kind === "final") {
            this.rememberFinal(session, chunk.text);
            if (session.status === "capturing") {
              const detection = detectQuestion(chunk.text);
              if (detection.detected) {
                void this.generateAnswer(
                  session,
                  detection.text,
                  false,
                  detection.confidence,
                );
              }
            }
          }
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

  private rememberFinal(session: RuntimeSession, text: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    session.lastFinalText = trimmed;
    session.recentFinals.push(trimmed);
    if (session.recentFinals.length > 12) {
      session.recentFinals.shift();
    }
  }

  private async generateAnswer(
    session: RuntimeSession,
    question: string,
    manual: boolean,
    confidence: number,
  ): Promise<void> {
    if (session.status !== "capturing") {
      return;
    }

    this.stopAnswerGeneration(session);
    const generation = session.answerGeneration + 1;
    session.answerGeneration = generation;
    const abort = new AbortController();
    session.answerAbort = abort;

    const questionId = randomUUID();
    this.publish(session, {
      type: "question.detected",
      questionId,
      text: question,
      confidence,
      manual,
    });

    const provider = this.answerProviderFactory();
    if (!provider) {
      this.publish(session, {
        type: "session.error",
        code: "answer_unavailable",
        message: ANSWER_KEY_REQUIRED_MESSAGE,
      });
      return;
    }

    const answerId = randomUUID();
    this.publish(session, {
      type: "answer.started",
      answerId,
      questionId,
    });

    try {
      const result = await provider.generate({
        question,
        transcriptContext: session.recentFinals,
        answerLanguage: session.config.answerLanguage,
        signal: abort.signal,
        onDelta: (delta) => {
          if (
            abort.signal.aborted ||
            session.answerGeneration !== generation ||
            session.status !== "capturing" ||
            !delta
          ) {
            return;
          }
          this.publish(session, {
            type: "answer.delta",
            answerId,
            delta,
          });
        },
      });

      if (
        abort.signal.aborted ||
        session.answerGeneration !== generation ||
        session.status !== "capturing"
      ) {
        return;
      }

      this.publish(session, {
        type: "answer.completed",
        answerId,
        text: result.text,
      });
      session.answerTokens += result.tokens;
      this.emitUsage(session);
      await this.persistUsage(session);
    } catch (error) {
      if (abort.signal.aborted || session.answerGeneration !== generation) {
        return;
      }
      if (session.status !== "capturing") {
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : "A reply could not be generated.";
      this.publish(session, {
        type: "session.error",
        code: "answer_unavailable",
        message,
      });
    } finally {
      if (session.answerAbort === abort) {
        session.answerAbort = null;
      }
    }
  }

  private stopAnswerGeneration(session: RuntimeSession): void {
    session.answerGeneration += 1;
    session.answerAbort?.abort();
    session.answerAbort = null;
  }

  private async stopForAllowance(session: RuntimeSession): Promise<void> {
    this.stopAnswerGeneration(session);
    if (session.transcription) {
      await session.transcription.close();
      session.transcription = null;
    }
    if (session.status === "capturing" || session.status === "paused") {
      session.status = transitionSession(session.status, "ended");
    }
    session.endedAt = new Date();
    this.publish(session, {
      type: "session.error",
      code: "allowance_exhausted",
      message: ALLOWANCE_EXHAUSTED_MESSAGE,
    });
    this.publish(session, {
      type: "session.ended",
      status: "ended",
      retainHistory: session.config.history === "save",
    });
    await this.persistSession(session);
  }

  private emitUsage(session: RuntimeSession): void {
    this.publish(session, {
      type: "session.usage.updated",
      audioMs: Math.round(session.audioMs),
      transcriptionUnits: session.transcriptionUnits,
      translationUnits: 0,
      answerTokens: session.answerTokens,
    });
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
      answerTokens: session.answerTokens,
      entitlementMs: session.entitlementMs,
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
      session.answerTokens,
      session.userId,
      session.entitlementMs,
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
