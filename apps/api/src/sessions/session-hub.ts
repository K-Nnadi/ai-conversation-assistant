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
  sessionEventEnvelopeSchema,
  shouldPersistEvent,
  type SessionEventEnvelope,
  type SessionEventPayload,
} from "@conversation-assistant/realtime-protocol";
import {
  answerStyleSchema,
  audioMsFromPcm16leBytes,
  captureConsentSchema,
  lifecycleFromStatus,
  resolveSessionName,
  sessionConfigSchema,
  sessionDraftPatchSchema,
  sessionStatusSchema,
  TRANSCRIPT_SAMPLE_RATE,
  transitionSession,
  uniqueAnswerSources,
  type AnswerStyle,
  type SessionConfig,
  type SessionLifecycle,
  type SessionStatus,
} from "@conversation-assistant/shared";
import { randomUUID } from "node:crypto";
import type { DataSource } from "typeorm";
import type { EntityId } from "../db/ids";
import {
  discardHistory,
  insertSession,
  persistEvent,
  persistReview,
  persistSession,
  persistUsage,
  persistUser,
} from "../db/persist";
import { generateSessionReview } from "../history/summary";
import type { KnowledgeHit } from "../knowledge/types";
import { pcm16leToWav } from "../history/wav";
import { MAX_AUDIO_FRAME_BYTES } from "../realtime/limits";
import { SessionEventLog } from "./event-log";
import { EntitlementService } from "../billing/entitlement-service";
import { MemoryEntitlementStore } from "../billing/entitlement-store";
import { ALLOWANCE_EXHAUSTED_MESSAGE } from "../billing/plans";

const MAX_RECORDING_BYTES = 60 * 1024 * 1024;

export interface SessionHubHooks {
  knowledge?: {
    assertReady(
      userId: string,
      sourceIds: EntityId[],
      proceedWithoutFailed?: boolean,
    ): Promise<void>;
    retrieve(
      userId: string,
      sourceIds: EntityId[],
      query: string,
      limit?: number,
    ): Promise<string[]>;
    retrieveHits?(
      userId: string,
      sourceIds: EntityId[],
      query: string,
      limit?: number,
    ): Promise<KnowledgeHit[]>;
    freezeVersions?(
      userId: string,
      sessionId: EntityId,
      sourceIds: EntityId[],
    ): Promise<void>;
  };
  history?: {
    saveRecording(
      sessionId: EntityId,
      mimeType: string,
      bytes: Uint8Array,
    ): Promise<void>;
    deleteRecording(sessionId: EntityId): Promise<void>;
    saveSummary(
      sessionId: EntityId,
      summary: { status: string; text: string | null; error: string | null },
    ): Promise<void>;
    saveReview?(
      sessionId: EntityId,
      review: {
        unansweredQuestions: string[];
        followUps: string[];
        feedback: string | null;
      },
    ): Promise<void>;
  };
  openaiKey?: (userId: string) => string | null;
}

export interface LiveSession {
  id: EntityId;
  userId: string;
  status: SessionStatus;
  lifecycle: SessionLifecycle;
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

export interface ReadinessItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface SessionReadiness {
  ready: boolean;
  items: ReadinessItem[];
}

type Listener = (event: SessionEventEnvelope) => void;

interface CurrentQuestion {
  questionId: string;
  text: string;
  confidence: number;
  manual: boolean;
}

interface CachedStyleAnswer {
  answerId: string;
  questionId: string;
  text: string;
  sources: Array<{
    sourceId: number;
    title: string;
    url: string | null;
    excerpt: string;
  }>;
  knowledgeMissing: boolean;
  answerStyle: AnswerStyle;
}

interface RuntimeSession extends LiveSession {
  log: SessionEventLog;
  listeners: Set<Listener>;
  transcription: TranscriptionSession | null;
  lastUsageEmitMs: number;
  lastFinalText: string | null;
  recentFinals: string[];
  answerAbort: AbortController | null;
  answerGeneration: number;
  recordedChunks: Uint8Array[];
  recordedBytes: number;
  currentQuestion: CurrentQuestion | null;
  styleAnswers: Partial<Record<AnswerStyle, CachedStyleAnswer>>;
}

export class SessionHub {
  private readonly sessions = new Map<EntityId, RuntimeSession>();
  private nextSessionId = 1;

  constructor(
    private readonly dataSource: DataSource | null,
    private readonly providerFactory: (
      userId: string,
    ) => TranscriptionProvider = () => selectTranscriptionProvider(),
    private readonly answerProviderFactory: (
      userId: string,
    ) => AnswerProvider | null = () => selectAnswerProvider(),
    private readonly hooks: SessionHubHooks = {},
    private readonly entitlements: EntitlementService = new EntitlementService(
      new MemoryEntitlementStore(),
    ),
  ) {}

  async createSession(
    userId: string,
    displayName: string,
    rawConfig: unknown,
  ): Promise<LiveSession> {
    const parsed = sessionConfigSchema.parse(rawConfig ?? {});
    const config: SessionConfig = {
      ...parsed,
      name: resolveSessionName(parsed.name, parsed.mode),
    };
    await this.persistUser(userId, displayName);
    const id = this.dataSource
      ? await insertSession(
          this.dataSource,
          {
            userId,
            displayName,
            status: "idle",
            lifecycle: "draft",
            config,
            startedAt: null,
            endedAt: null,
          },
          config.history === "save",
        )
      : this.nextSessionId++;
    const session: RuntimeSession = {
      id,
      userId,
      status: "idle",
      lifecycle: "draft",
      config,
      createdAt: new Date().toISOString(),
      startedAt: null,
      endedAt: null,
      audioMs: 0,
      transcriptionUnits: 0,
      answerTokens: 0,
      entitlementMs: 0,
      lastAudioSequence: 0,
      log: new SessionEventLog(id),
      listeners: new Set(),
      transcription: null,
      lastUsageEmitMs: 0,
      lastFinalText: null,
      recentFinals: [],
      answerAbort: null,
      answerGeneration: 0,
      recordedChunks: [],
      recordedBytes: 0,
      currentQuestion: null,
      styleAnswers: {},
    };
    this.sessions.set(session.id, session);
    return this.publicSession(session);
  }

  getSession(sessionId: EntityId, userId: string): LiveSession {
    return this.publicSession(this.requireOwned(sessionId, userId));
  }

  listDrafts(userId: string): LiveSession[] {
    return [...this.sessions.values()]
      .filter(
        (session) =>
          session.userId === userId &&
          (session.lifecycle === "draft" || session.lifecycle === "ready"),
      )
      .map((session) => this.publicSession(session));
  }

  listLiveSessions(userId: string): LiveSession[] {
    return [...this.sessions.values()]
      .filter(
        (session) =>
          session.userId === userId &&
          (session.lifecycle === "active" || session.lifecycle === "paused"),
      )
      .map((session) => this.publicSession(session));
  }

  async hydrateDrafts(): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    const rows = (await this.dataSource.query(
      `SELECT s.*, u.auth_subject
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.lifecycle IN ('draft', 'ready', 'active', 'paused')
          AND s.ended_at IS NULL
          AND s.deleted_at IS NULL`,
    )) as Array<Record<string, unknown>>;
    for (const row of rows) {
      const id = Number(row.id);
      if (this.sessions.has(id)) {
        continue;
      }
      try {
        const sourceIds = parseIdList(row.knowledge_source_ids);
        const config = sessionConfigSchema.parse({
          mode: row.mode,
          history: row.history,
          name: row.name ?? "",
          description: row.description ?? "",
          sourceLanguage: row.source_language ?? "auto",
          readingLanguage: row.reading_language ?? "en",
          answerLanguage: row.answer_language ?? "en",
          translationMode: row.translation_mode ?? "off",
          knowledgeSourceIds: sourceIds,
          recordAudio: Boolean(row.record_audio),
          proceedWithoutFailedSources: Boolean(row.proceed_without_failed),
          proceedWithoutContext: Boolean(row.proceed_without_context),
          audioDeviceId: (row.audio_device_id as string | null) ?? undefined,
          interviewRole:
            typeof row.interview_role === "string" ? row.interview_role : "",
          interviewRoleFamily:
            typeof row.interview_role_family === "string"
              ? row.interview_role_family
              : "",
          answerStyle: row.answer_style ?? "talking_points",
          captureConsent: parseJsonValue(row.capture_consent) ?? undefined,
        });
        const lifecycle = (row.lifecycle as SessionLifecycle) ?? "draft";
        const restoredStatus = restoreLiveStatus(row.status, lifecycle);
        const session: RuntimeSession = {
          id,
          userId: String(row.auth_subject ?? row.user_id),
          status: restoredStatus,
          lifecycle,
          config,
          createdAt: new Date(String(row.created_at)).toISOString(),
          startedAt: row.started_at ? new Date(String(row.started_at)) : null,
          endedAt: null,
          audioMs: 0,
          transcriptionUnits: 0,
          answerTokens: 0,
          entitlementMs: 0,
          lastAudioSequence: 0,
          log: new SessionEventLog(id),
          listeners: new Set(),
          transcription: null,
          lastUsageEmitMs: 0,
          lastFinalText: null,
          recentFinals: [],
          answerAbort: null,
          answerGeneration: 0,
          recordedChunks: [],
          recordedBytes: 0,
          currentQuestion: null,
          styleAnswers: {},
        };
        await this.restoreSessionRuntime(session);
        this.sessions.set(id, session);
        if (session.status === "capturing") {
          try {
            await this.ensureTranscription(session);
          } catch {
            // Keep the live session so the overlay can reconnect; ingest will
            // surface a provider error if transcription is still unavailable.
          }
        }
      } catch {
        // Skip a row that cannot be restored rather than blocking API start.
      }
    }
  }

  async updateDraft(
    sessionId: EntityId,
    userId: string,
    rawPatch: unknown,
  ): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    if (session.status !== "idle") {
      throw new Error("Only a draft session can be edited.");
    }
    const patch = sessionDraftPatchSchema.parse(rawPatch ?? {});
    const next = sessionConfigSchema.parse({
      ...session.config,
      ...patch,
      knowledgeSourceIds:
        patch.knowledgeSourceIds ?? session.config.knowledgeSourceIds,
    });
    session.config = {
      ...next,
      name: resolveSessionName(next.name, next.mode),
    };
    session.lifecycle = "draft";
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async readiness(sessionId: EntityId, userId: string): Promise<SessionReadiness> {
    const session = this.requireOwned(sessionId, userId);
    return this.buildReadiness(session);
  }

  async markReady(sessionId: EntityId, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    const readiness = await this.buildReadiness(session);
    if (!readiness.ready) {
      throw new Error(
        readiness.items.find((item) => !item.ok)?.detail ||
          "The session is not ready to start.",
      );
    }
    session.lifecycle = "ready";
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async start(
    sessionId: EntityId,
    userId: string,
    rawStart: unknown = {},
  ): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    const startBody = (rawStart ?? {}) as {
      captureConsent?: unknown;
      audioDeviceId?: string | null;
      proceedWithoutFailedSources?: boolean;
      proceedWithoutContext?: boolean;
    };
    if (startBody.captureConsent) {
      session.config = {
        ...session.config,
        captureConsent: captureConsentSchema.parse(startBody.captureConsent),
      };
    }
    if (startBody.audioDeviceId !== undefined) {
      session.config = {
        ...session.config,
        audioDeviceId: startBody.audioDeviceId,
      };
    }
    if (startBody.proceedWithoutFailedSources !== undefined) {
      session.config = {
        ...session.config,
        proceedWithoutFailedSources: startBody.proceedWithoutFailedSources,
      };
    }
    if (startBody.proceedWithoutContext !== undefined) {
      session.config = {
        ...session.config,
        proceedWithoutContext: startBody.proceedWithoutContext,
      };
    }
    if (!session.config.captureConsent) {
      throw new Error("Confirm capture permission before starting.");
    }
    if (session.config.knowledgeSourceIds.length > 0) {
      if (!this.hooks.knowledge) {
        throw new Error(
          "Process and index selected materials before starting the session.",
        );
      }
      await this.hooks.knowledge.assertReady(
        userId,
        session.config.knowledgeSourceIds,
        session.config.proceedWithoutFailedSources,
      );
    }
    const readiness = await this.buildReadiness(session);
    if (!readiness.ready) {
      throw new Error(
        readiness.items.find((item) => !item.ok)?.detail ||
          "The session is not ready to start.",
      );
    }
    if (this.hooks.knowledge?.freezeVersions) {
      await this.hooks.knowledge.freezeVersions(
        userId,
        session.id,
        session.config.knowledgeSourceIds,
      );
    }
    await this.entitlements.assertCanStart(session.userId);
    session.status = transitionSession(session.status, "capturing");
    session.lifecycle = "active";
    try {
      await this.ensureTranscription(session);
    } catch (error) {
      session.status = "error";
      session.lifecycle = "failed";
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

  async pause(sessionId: EntityId, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    session.status = transitionSession(session.status, "paused");
    session.lifecycle = "paused";
    this.stopAnswerGeneration(session);
    this.publish(session, { type: "session.paused", status: "paused" });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async resume(sessionId: EntityId, userId: string): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    await this.entitlements.assertCanStart(session.userId);
    session.status = transitionSession(session.status, "capturing");
    session.lifecycle = "active";
    await this.ensureTranscription(session);
    this.publish(session, { type: "session.resumed", status: "capturing" });
    await this.persistSession(session);
    return this.publicSession(session);
  }

  async setAnswerStyle(
    sessionId: EntityId,
    userId: string,
    rawStyle: unknown,
  ): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    if (session.status === "ended") {
      throw new Error("Answer style can only be changed before the session ends");
    }
    const answerStyle = answerStyleSchema.parse(
      typeof rawStyle === "object" && rawStyle !== null && "answerStyle" in rawStyle
        ? (rawStyle as { answerStyle?: unknown }).answerStyle
        : rawStyle,
    );
    const previousStyle = session.config.answerStyle ?? "talking_points";
    session.config = {
      ...session.config,
      answerStyle,
    };
    await this.persistSession(session);
    if (previousStyle !== answerStyle) {
      await this.showAnswerStyle(session, answerStyle);
    }
    return this.publicSession(session);
  }

  async requestReply(
    sessionId: EntityId,
    userId: string,
    rawStyle?: unknown,
  ): Promise<LiveSession> {
    const session = this.requireOwned(sessionId, userId);
    if (session.status !== "capturing") {
      throw new Error("Replies can only be generated while the session is capturing");
    }
    const requestedStyle =
      typeof rawStyle === "object" && rawStyle !== null && "answerStyle" in rawStyle
        ? (rawStyle as { answerStyle?: unknown }).answerStyle
        : rawStyle;
    if (requestedStyle !== undefined && requestedStyle !== null && requestedStyle !== "") {
      session.config = {
        ...session.config,
        answerStyle: answerStyleSchema.parse(requestedStyle),
      };
      await this.persistSession(session);
    }
    const latest = session.lastFinalText?.trim();
    if (!latest) {
      throw new Error("No transcript is available to reply to yet");
    }
    await this.generateAnswer(session, latest, true, 1);
    return this.publicSession(session);
  }

  async end(
    sessionId: EntityId,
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
    session.lifecycle = "processing";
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
    await this.finalizeRecording(session, retainHistory);
    if (!retainHistory) {
      await this.discardHistory(session.id);
      session.lifecycle = lifecycleFromStatus("ended", {
        started: Boolean(session.startedAt),
        retainHistory: false,
      });
    } else {
      await this.writeSummary(session);
      session.lifecycle = "completed";
    }
    await this.persistSession(session, { retainHistory });
    session.recordedChunks = [];
    session.recordedBytes = 0;
    return this.publicSession(session);
  }

  subscribe(
    sessionId: EntityId,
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
    sessionId: EntityId,
    userId: string,
    lastAcknowledgedSequence: number,
  ): SessionEventEnvelope[] {
    const session = this.requireOwned(sessionId, userId);
    return session.log.replayAfter(lastAcknowledgedSequence);
  }

  async ingestAudio(
    sessionId: EntityId,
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
    if (pcm.byteLength === 0 || pcm.byteLength > MAX_AUDIO_FRAME_BYTES) {
      return;
    }
    this.captureRecording(session, pcm);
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
      const provider = this.providerFactory(session.userId);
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
    options?: { reuseQuestionId?: string },
  ): Promise<void> {
    if (session.status !== "capturing") {
      return;
    }

    this.stopAnswerGeneration(session);
    const generation = session.answerGeneration + 1;
    session.answerGeneration = generation;
    const abort = new AbortController();
    session.answerAbort = abort;

    const reuseQuestionId = options?.reuseQuestionId;
    const questionId = reuseQuestionId ?? randomUUID();
    if (!reuseQuestionId) {
      session.currentQuestion = {
        questionId,
        text: question,
        confidence,
        manual,
      };
      session.styleAnswers = {};
      this.publish(session, {
        type: "question.detected",
        questionId,
        text: question,
        confidence,
        manual,
      });
    }

    const provider = this.answerProviderFactory(session.userId);
    if (!provider) {
      this.publish(session, {
        type: "session.error",
        code: "answer_unavailable",
        message: ANSWER_KEY_REQUIRED_MESSAGE,
      });
      return;
    }

    const answerId = randomUUID();
    const answerStyle = session.config.answerStyle ?? "talking_points";
    this.publish(session, {
      type: "answer.started",
      answerId,
      questionId,
      answerStyle,
    });

    try {
      const knowledgeLimit = 12;
      const knowledgeHits = this.hooks.knowledge?.retrieveHits
        ? await this.hooks.knowledge.retrieveHits(
            session.userId,
            session.config.knowledgeSourceIds,
            question,
            knowledgeLimit,
          )
        : [];
      const knowledgeContext =
        knowledgeHits.length > 0
          ? knowledgeHits.map((hit) => hit.excerpt)
          : this.hooks.knowledge
            ? await this.hooks.knowledge.retrieve(
                session.userId,
                session.config.knowledgeSourceIds,
                question,
                knowledgeLimit,
              )
            : [];
      const knowledgeMissing =
        session.config.knowledgeSourceIds.length > 0 &&
        knowledgeHits.length === 0 &&
        knowledgeContext.length === 0;
      const result = await provider.generate({
        question,
        transcriptContext: session.recentFinals,
        knowledgeContext,
        knowledgeHits,
        knowledgeMissing,
        answerLanguage: session.config.answerLanguage,
        sessionMode: session.config.mode,
        interviewRole: session.config.interviewRole,
        interviewRoleFamily: session.config.interviewRoleFamily,
        answerStyle,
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

      const sources = uniqueAnswerSources(knowledgeHits);
      this.publish(session, {
        type: "answer.completed",
        answerId,
        questionId,
        text: result.text,
        sources,
        knowledgeMissing,
        answerStyle,
      });
      session.styleAnswers[answerStyle] = {
        answerId,
        questionId,
        text: result.text,
        sources,
        knowledgeMissing,
        answerStyle,
      };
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

  private async showAnswerStyle(
    session: RuntimeSession,
    answerStyle: AnswerStyle,
  ): Promise<void> {
    if (session.status !== "capturing" || !session.currentQuestion) {
      return;
    }
    const hasCompletedAnswer = Object.values(session.styleAnswers).some(
      (answer) => Boolean(answer?.text),
    );
    if (!hasCompletedAnswer && !session.answerAbort) {
      return;
    }
    const cached = session.styleAnswers[answerStyle];
    if (cached?.text) {
      this.stopAnswerGeneration(session);
      this.republishCachedAnswer(session, cached);
      return;
    }
    await this.generateAnswer(
      session,
      session.currentQuestion.text,
      session.currentQuestion.manual,
      session.currentQuestion.confidence,
      { reuseQuestionId: session.currentQuestion.questionId },
    );
  }

  private republishCachedAnswer(
    session: RuntimeSession,
    cached: CachedStyleAnswer,
  ): void {
    const answerId = randomUUID();
    this.publish(session, {
      type: "answer.started",
      answerId,
      questionId: cached.questionId,
      answerStyle: cached.answerStyle,
    });
    this.publish(session, {
      type: "answer.completed",
      answerId,
      questionId: cached.questionId,
      text: cached.text,
      sources: cached.sources,
      knowledgeMissing: cached.knowledgeMissing,
      answerStyle: cached.answerStyle,
    });
    session.styleAnswers[cached.answerStyle] = {
      ...cached,
      answerId,
    };
  }

  private stopAnswerGeneration(session: RuntimeSession): void {
    session.answerGeneration += 1;
    session.answerAbort?.abort();
    session.answerAbort = null;
  }

  private async stopForAllowance(session: RuntimeSession): Promise<void> {
    this.publish(session, {
      type: "session.error",
      code: "allowance_exhausted",
      message: ALLOWANCE_EXHAUSTED_MESSAGE,
    });
    await this.end(
      session.id,
      session.userId,
      session.config.history === "save",
    );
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
    if (this.dataSource && shouldPersistEvent(payload.type)) {
      void this.persistEvent(session, event);
    }
  }

  private requireOwned(sessionId: EntityId, userId: string): RuntimeSession {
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
      lifecycle: session.lifecycle,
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

  private async buildReadiness(
    session: RuntimeSession,
  ): Promise<SessionReadiness> {
    const named = Boolean(session.config.name.trim());
    const hasContext =
      Boolean(session.config.description.trim()) ||
      session.config.knowledgeSourceIds.length > 0 ||
      session.config.proceedWithoutContext ||
      session.config.knowledgeSourceIds.length === 0;
    let sourcesOk = true;
    let sourcesDetail = "No session sources selected.";
    if (session.config.knowledgeSourceIds.length > 0 && this.hooks.knowledge) {
      try {
        await this.hooks.knowledge.assertReady(
          session.userId,
          session.config.knowledgeSourceIds,
          session.config.proceedWithoutFailedSources,
        );
        sourcesDetail = session.config.proceedWithoutFailedSources
          ? "Ready sources will be used. Failed sources were excluded."
          : "Selected sources are indexed.";
      } catch (error) {
        sourcesOk = false;
        sourcesDetail =
          error instanceof Error
            ? error.message
            : "Process and index selected materials before starting the session.";
      }
    }
    const languagesOk = Boolean(
      session.config.sourceLanguage &&
        session.config.readingLanguage &&
        session.config.answerLanguage,
    );
    const audioOk = session.config.audioDeviceId !== null;
    const permissionsOk = Boolean(session.config.captureConsent);
    const items: ReadinessItem[] = [
      {
        id: "name",
        label: "Named session",
        ok: named,
        detail: named ? session.config.name : "Add a session name.",
      },
      {
        id: "context",
        label: "Available context",
        ok: hasContext && sourcesOk,
        detail: hasContext
          ? session.config.knowledgeSourceIds.length === 0 &&
            !session.config.description.trim()
            ? "Conversation only. Add a description or sources if you want extra context."
            : sourcesDetail
          : "Add a description or sources, or choose to proceed without extra context.",
      },
      {
        id: "audio",
        label: "Audio check",
        ok: audioOk || session.config.audioDeviceId === undefined,
        detail:
          session.config.audioDeviceId === null
            ? "Select an output device before starting."
            : "An output device is available.",
      },
      {
        id: "languages",
        label: "Languages",
        ok: languagesOk,
        detail: languagesOk
          ? `${session.config.sourceLanguage} → ${session.config.answerLanguage}`
          : "Set source, reading, and answer languages.",
      },
      {
        id: "permissions",
        label: "Capture and retention",
        ok: permissionsOk || session.status === "idle",
        detail: session.config.recordAudio
          ? "Transcript history and an optional recording can be saved."
          : "Recording stays off unless you enable it. Confirm capture permission at start.",
      },
    ];
    return {
      ready: items.every((item) => item.ok),
      items,
    };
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

  private async restoreSessionRuntime(session: RuntimeSession): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    const eventRows = (await this.dataSource.query(
      `SELECT event_id, sequence, payload, server_timestamp
         FROM session_events
        WHERE session_id = $1
          AND deleted_at IS NULL
        ORDER BY sequence ASC`,
      [session.id],
    )) as Array<Record<string, unknown>>;
    const restored: SessionEventEnvelope[] = [];
    for (const row of eventRows) {
      const parsed = sessionEventEnvelopeSchema.safeParse({
        sessionId: session.id,
        eventId: String(row.event_id),
        sequence: Number(row.sequence),
        serverTimestamp: new Date(String(row.server_timestamp)).toISOString(),
        payload:
          typeof row.payload === "string"
            ? JSON.parse(row.payload)
            : row.payload,
      });
      if (parsed.success) {
        restored.push(parsed.data);
      }
    }
    session.log.restore(restored);
    for (const event of restored) {
      if (event.payload.type === "transcript.final") {
        this.rememberFinal(session, event.payload.text);
      }
      if (event.payload.type === "question.detected") {
        session.currentQuestion = {
          questionId: event.payload.questionId,
          text: event.payload.text,
          confidence: event.payload.confidence,
          manual: event.payload.manual,
        };
        session.styleAnswers = {};
      }
      if (event.payload.type === "answer.completed" && event.payload.text) {
        const answerStyle = event.payload.answerStyle ?? "talking_points";
        session.styleAnswers[answerStyle] = {
          answerId: event.payload.answerId,
          questionId:
            event.payload.questionId ??
            session.currentQuestion?.questionId ??
            event.payload.answerId,
          text: event.payload.text,
          sources: uniqueAnswerSources(event.payload.sources ?? []),
          knowledgeMissing: event.payload.knowledgeMissing === true,
          answerStyle,
        };
      }
    }

    const usageRows = (await this.dataSource.query(
      `SELECT audio_ms, transcription_units, answer_tokens, entitlement_ms
         FROM usage_records
        WHERE session_id = $1
          AND deleted_at IS NULL
        LIMIT 1`,
      [session.id],
    )) as Array<Record<string, unknown>>;
    const usage = usageRows[0];
    if (usage) {
      session.audioMs = Number(usage.audio_ms ?? 0);
      session.transcriptionUnits = Number(usage.transcription_units ?? 0);
      session.answerTokens = Number(usage.answer_tokens ?? 0);
      session.entitlementMs = Number(usage.entitlement_ms ?? 0);
      session.lastUsageEmitMs = session.audioMs;
    }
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

  private async discardHistory(sessionId: EntityId): Promise<void> {
    if (this.hooks.history) {
      await this.hooks.history.deleteRecording(sessionId);
    }
    if (!this.dataSource) {
      return;
    }
    await discardHistory(this.dataSource, sessionId);
  }

  private captureRecording(session: RuntimeSession, pcm: Uint8Array): void {
    if (!session.config.recordAudio) {
      return;
    }
    if (session.recordedBytes + pcm.byteLength > MAX_RECORDING_BYTES) {
      return;
    }
    session.recordedChunks.push(pcm.slice());
    session.recordedBytes += pcm.byteLength;
  }

  private async finalizeRecording(
    session: RuntimeSession,
    retainHistory: boolean,
  ): Promise<void> {
    if (!this.hooks.history) {
      return;
    }
    if (!retainHistory || !session.config.recordAudio || session.recordedBytes === 0) {
      await this.hooks.history.deleteRecording(session.id);
      return;
    }
    const pcm = concatBytes(session.recordedChunks, session.recordedBytes);
    await this.hooks.history.saveRecording(
      session.id,
      "audio/wav",
      pcm16leToWav(pcm),
    );
  }

  private async writeSummary(session: RuntimeSession): Promise<void> {
    if (!this.hooks.history) {
      return;
    }
    const events = session.log.durableEvents();
    const transcript = events
      .filter((event) => event.payload.type === "transcript.final")
      .map((event) =>
        event.payload.type === "transcript.final" ? event.payload.text : "",
      );
    const questions = events
      .filter((event) => event.payload.type === "question.detected")
      .map((event) =>
        event.payload.type === "question.detected" ? event.payload.text : "",
      );
    const answers = events
      .filter((event) => event.payload.type === "answer.completed")
      .map((event) =>
        event.payload.type === "answer.completed" ? event.payload.text : "",
      );

    await this.hooks.history.saveSummary(session.id, {
      status: "pending",
      text: null,
      error: null,
    });
    try {
      const review = await generateSessionReview({
        apiKey: this.hooks.openaiKey?.(session.userId) ?? null,
        transcript,
        questions,
        answers,
      });
      await this.hooks.history.saveSummary(session.id, {
        status: "ready",
        text: review.summary,
        error: null,
      });
      if (this.hooks.history.saveReview) {
        await this.hooks.history.saveReview(session.id, {
          unansweredQuestions: review.unansweredQuestions,
          followUps: review.followUps,
          feedback: review.feedback,
        });
      } else if (this.dataSource) {
        await persistReview(this.dataSource, session.id, {
          unansweredQuestions: review.unansweredQuestions,
          followUps: review.followUps,
          feedback: review.feedback,
        });
      }
    } catch (error) {
      await this.hooks.history.saveSummary(session.id, {
        status: "failed",
        text: null,
        error:
          error instanceof Error
            ? error.message
            : "A post-session summary could not be generated.",
      });
    }
  }
}

function concatBytes(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sessionRetain(config: SessionConfig | undefined): boolean {
  return config?.history === "save";
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function parseIdList(value: unknown): number[] {
  const parsed = parseJsonValue(value);
  return Array.isArray(parsed)
    ? parsed.map((entry) => Number(entry)).filter((entry) => Number.isInteger(entry) && entry > 0)
    : [];
}

function restoreLiveStatus(
  rawStatus: unknown,
  lifecycle: SessionLifecycle,
): SessionStatus {
  const parsed = sessionStatusSchema.safeParse(rawStatus);
  if (lifecycle === "paused") {
    return "paused";
  }
  if (lifecycle === "active") {
    return parsed.success && parsed.data === "paused" ? "paused" : "capturing";
  }
  return "idle";
}
