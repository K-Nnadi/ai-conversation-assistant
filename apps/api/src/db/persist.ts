import type { DataSource } from "typeorm";
import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import type {
  SessionConfig,
  SessionLifecycle,
  SessionStatus,
} from "@conversation-assistant/shared";
import { authMetadata } from "./entity-metadata";
import type { EntityId } from "./ids";

export async function persistUser(
  dataSource: DataSource,
  authSubject: string,
  displayName: string,
): Promise<EntityId> {
  const rows = (await dataSource.query(
    `INSERT INTO users (auth_subject, display_name, metadata)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (auth_subject) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       updated_at = NOW(),
       deleted_at = NULL
     RETURNING id`,
    [authSubject, displayName, JSON.stringify(authMetadata(authSubject))],
  )) as Array<{ id: number }>;
  return Number(rows[0]?.id);
}

export async function resolveUserId(
  dataSource: DataSource,
  authSubject: string,
): Promise<EntityId | null> {
  const rows = (await dataSource.query(
    `SELECT id FROM users WHERE auth_subject = $1 AND deleted_at IS NULL`,
    [authSubject],
  )) as Array<{ id: number }>;
  return rows[0] ? Number(rows[0].id) : null;
}

export async function insertSession(
  dataSource: DataSource,
  session: {
    userId: string;
    displayName?: string;
    status: SessionStatus;
    lifecycle: SessionLifecycle;
    config: SessionConfig;
    startedAt: Date | null;
    endedAt: Date | null;
    audioMs?: number;
  },
  retainHistory: boolean,
): Promise<EntityId> {
  const userPk = await persistUser(
    dataSource,
    session.userId,
    session.displayName ?? session.userId,
  );
  const durationMs =
    session.startedAt && session.endedAt
      ? Math.max(0, session.endedAt.getTime() - session.startedAt.getTime())
      : session.audioMs ?? null;

  const rows = (await dataSource.query(
    `INSERT INTO sessions (
        user_id, status, mode, history, source_language, capture_consent,
        retain_history, started_at, ended_at, name, description, record_audio,
        knowledge_source_ids, lifecycle, reading_language, answer_language,
        translation_mode, duration_ms, proceed_without_failed,
        proceed_without_context, audio_device_id, interview_role,
        interview_role_family, answer_style
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
      RETURNING id`,
    [
      userPk,
      session.status,
      session.config.mode,
      session.config.history,
      session.config.sourceLanguage,
      session.config.captureConsent ?? null,
      retainHistory,
      session.startedAt,
      session.endedAt,
      session.config.name,
      session.config.description,
      session.config.recordAudio,
      JSON.stringify(session.config.knowledgeSourceIds),
      session.lifecycle,
      session.config.readingLanguage,
      session.config.answerLanguage,
      session.config.translationMode,
      durationMs,
      session.config.proceedWithoutFailedSources,
      session.config.proceedWithoutContext,
      session.config.audioDeviceId ?? null,
      session.config.interviewRole,
      session.config.interviewRoleFamily,
      session.config.answerStyle,
    ],
  )) as Array<{ id: number }>;
  const sessionId = Number(rows[0]?.id);
  await replaceSessionSources(dataSource, sessionId, session.config.knowledgeSourceIds);
  return sessionId;
}

export async function persistSession(
  dataSource: DataSource,
  session: {
    id: EntityId;
    userId: string;
    status: SessionStatus;
    lifecycle: SessionLifecycle;
    config: SessionConfig;
    startedAt: Date | null;
    endedAt: Date | null;
    audioMs?: number;
  },
  retainHistory: boolean,
): Promise<void> {
  const userPk =
    (await resolveUserId(dataSource, session.userId)) ??
    (await persistUser(dataSource, session.userId, session.userId));
  const durationMs =
    session.startedAt && session.endedAt
      ? Math.max(0, session.endedAt.getTime() - session.startedAt.getTime())
      : session.audioMs ?? null;

  await dataSource.query(
    `UPDATE sessions SET
        user_id = $2,
        status = $3,
        mode = $4,
        history = $5,
        source_language = $6,
        capture_consent = $7,
        retain_history = $8,
        started_at = COALESCE(started_at, $9),
        ended_at = $10,
        name = $11,
        description = $12,
        record_audio = $13,
        knowledge_source_ids = $14::jsonb,
        lifecycle = $15,
        reading_language = $16,
        answer_language = $17,
        translation_mode = $18,
        duration_ms = $19,
        proceed_without_failed = $20,
        proceed_without_context = $21,
        audio_device_id = $22,
        interview_role = $23,
        interview_role_family = $24,
        answer_style = $25,
        updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL`,
    [
      session.id,
      userPk,
      session.status,
      session.config.mode,
      session.config.history,
      session.config.sourceLanguage,
      session.config.captureConsent ?? null,
      retainHistory,
      session.startedAt,
      session.endedAt,
      session.config.name,
      session.config.description,
      session.config.recordAudio,
      JSON.stringify(session.config.knowledgeSourceIds),
      session.lifecycle,
      session.config.readingLanguage,
      session.config.answerLanguage,
      session.config.translationMode,
      durationMs,
      session.config.proceedWithoutFailedSources,
      session.config.proceedWithoutContext,
      session.config.audioDeviceId ?? null,
      session.config.interviewRole,
      session.config.interviewRoleFamily,
      session.config.answerStyle,
    ],
  );

  await replaceSessionSources(
    dataSource,
    session.id,
    session.config.knowledgeSourceIds,
  );
}

async function replaceSessionSources(
  dataSource: DataSource,
  sessionId: EntityId,
  sourceIds: number[],
): Promise<void> {
  for (const sourceId of sourceIds) {
    await dataSource.query(
      `INSERT INTO session_knowledge_sources (session_id, source_id)
       VALUES ($1,$2)
       ON CONFLICT DO NOTHING`,
      [sessionId, sourceId],
    );
  }
}

export async function persistEvent(
  dataSource: DataSource,
  event: SessionEventEnvelope,
): Promise<void> {
  await dataSource.query(
    `INSERT INTO session_events (
        session_id, event_id, sequence, name, payload, server_timestamp
      ) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (event_id) WHERE deleted_at IS NULL DO NOTHING`,
    [
      event.sessionId,
      event.eventId,
      event.sequence,
      event.payload.type,
      JSON.stringify(event.payload),
      event.serverTimestamp,
    ],
  );

  if (event.payload.type === "transcript.final") {
    await dataSource.query(
      `INSERT INTO transcript_segments (
          session_id, segment_id, text, language, started_at_ms, ended_at_ms, is_final
        ) VALUES ($1,$2,$3,$4,$5,$6,true)`,
      [
        event.sessionId,
        event.payload.segmentId,
        event.payload.text,
        event.payload.language ?? null,
        Math.round(event.payload.startedAtMs),
        event.payload.endedAtMs === undefined
          ? null
          : Math.round(event.payload.endedAtMs),
      ],
    );
  }

  if (event.payload.type === "translation.final") {
    await dataSource.query(
      `INSERT INTO translations (
          session_id, segment_id, source_language, target_language, text
        ) VALUES ($1,$2,$3,$4,$5)`,
      [
        event.sessionId,
        event.payload.segmentId,
        event.payload.sourceLanguage,
        event.payload.targetLanguage,
        event.payload.text,
      ],
    );
  }
}

export async function persistUsage(
  dataSource: DataSource,
  sessionId: EntityId,
  audioMs: number,
  transcriptionUnits: number,
  answerTokens = 0,
  userId?: string,
  entitlementMs = 0,
): Promise<void> {
  const userPk = userId ? await resolveUserId(dataSource, userId) : null;
  await dataSource.query(
    `INSERT INTO usage_records (session_id, user_id, audio_ms, transcription_units, answer_tokens, entitlement_ms, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,NOW())
     ON CONFLICT (session_id) WHERE deleted_at IS NULL DO UPDATE SET
       user_id = COALESCE(EXCLUDED.user_id, usage_records.user_id),
       audio_ms = EXCLUDED.audio_ms,
       transcription_units = EXCLUDED.transcription_units,
       answer_tokens = EXCLUDED.answer_tokens,
       entitlement_ms = EXCLUDED.entitlement_ms,
       updated_at = NOW()`,
    [
      sessionId,
      userPk,
      audioMs,
      transcriptionUnits,
      answerTokens,
      entitlementMs,
    ],
  );
}

export async function persistReview(
  dataSource: DataSource,
  sessionId: EntityId,
  review: {
    unansweredQuestions: string[];
    followUps: string[];
    feedback: string | null;
  },
): Promise<void> {
  await dataSource.query(
    `UPDATE sessions
        SET unanswered_questions = $2::jsonb,
            follow_ups = $3::jsonb,
            feedback = $4,
            updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL`,
    [
      sessionId,
      JSON.stringify(review.unansweredQuestions),
      JSON.stringify(review.followUps),
      review.feedback,
    ],
  );
}

export async function discardHistory(
  dataSource: DataSource,
  sessionId: EntityId,
): Promise<void> {
  await dataSource.query(
    `UPDATE transcript_segments SET deleted_at = NOW(), updated_at = NOW()
      WHERE session_id = $1 AND deleted_at IS NULL`,
    [sessionId],
  );
  await dataSource.query(
    `UPDATE session_events SET deleted_at = NOW(), updated_at = NOW()
      WHERE session_id = $1 AND deleted_at IS NULL`,
    [sessionId],
  );
  await dataSource.query(
    `UPDATE translations SET deleted_at = NOW(), updated_at = NOW()
      WHERE session_id = $1 AND deleted_at IS NULL`,
    [sessionId],
  );
  await dataSource.query(
    `UPDATE session_recordings SET deleted_at = NOW(), updated_at = NOW()
      WHERE session_id = $1 AND deleted_at IS NULL`,
    [sessionId],
  );
}
