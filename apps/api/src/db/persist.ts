import { randomUUID } from "node:crypto";
import type { DataSource } from "typeorm";
import type { SessionEventEnvelope } from "@conversation-assistant/realtime-protocol";
import type {
  SessionConfig,
  SessionLifecycle,
  SessionStatus,
} from "@conversation-assistant/shared";

export async function persistUser(
  dataSource: DataSource,
  userId: string,
  displayName: string,
): Promise<void> {
  await dataSource.query(
    `INSERT INTO users (id, display_name)
     VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name`,
    [userId, displayName],
  );
}

export async function persistSession(
  dataSource: DataSource,
  session: {
    id: string;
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
  const durationMs =
    session.startedAt && session.endedAt
      ? Math.max(0, session.endedAt.getTime() - session.startedAt.getTime())
      : session.audioMs ?? null;

  await dataSource.query(
    `INSERT INTO sessions (
        id, user_id, status, mode, history, source_language, capture_consent,
        retain_history, started_at, ended_at, name, description, record_audio,
        knowledge_source_ids, lifecycle, reading_language, answer_language,
        translation_mode, duration_ms, proceed_without_failed,
        proceed_without_context, audio_device_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20,$21,$22)
      ON CONFLICT (id) DO UPDATE SET
        status = EXCLUDED.status,
        mode = EXCLUDED.mode,
        history = EXCLUDED.history,
        source_language = EXCLUDED.source_language,
        capture_consent = EXCLUDED.capture_consent,
        retain_history = EXCLUDED.retain_history,
        started_at = COALESCE(sessions.started_at, EXCLUDED.started_at),
        ended_at = EXCLUDED.ended_at,
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        record_audio = EXCLUDED.record_audio,
        knowledge_source_ids = EXCLUDED.knowledge_source_ids,
        lifecycle = EXCLUDED.lifecycle,
        reading_language = EXCLUDED.reading_language,
        answer_language = EXCLUDED.answer_language,
        translation_mode = EXCLUDED.translation_mode,
        duration_ms = EXCLUDED.duration_ms,
        proceed_without_failed = EXCLUDED.proceed_without_failed,
        proceed_without_context = EXCLUDED.proceed_without_context,
        audio_device_id = EXCLUDED.audio_device_id`,
    [
      session.id,
      session.userId,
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
    ],
  );

  for (const sourceId of session.config.knowledgeSourceIds) {
    await dataSource.query(
      `INSERT INTO session_knowledge_sources (session_id, source_id)
       VALUES ($1,$2)
       ON CONFLICT DO NOTHING`,
      [session.id, sourceId],
    );
  }
}

export async function persistEvent(
  dataSource: DataSource,
  event: SessionEventEnvelope,
): Promise<void> {
  await dataSource.query(
    `INSERT INTO session_events (
        id, session_id, event_id, sequence, name, payload, server_timestamp
      ) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (event_id) DO NOTHING`,
    [
      event.eventId,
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
          id, session_id, segment_id, text, language, started_at_ms, ended_at_ms, is_final
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,true)`,
      [
        randomUUID(),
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
          id, session_id, segment_id, source_language, target_language, text
        ) VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        randomUUID(),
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
  sessionId: string,
  audioMs: number,
  transcriptionUnits: number,
  answerTokens = 0,
  userId?: string,
  entitlementMs = 0,
): Promise<void> {
  await dataSource.query(
    `INSERT INTO usage_records (id, session_id, user_id, audio_ms, transcription_units, answer_tokens, entitlement_ms, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
     ON CONFLICT (session_id) DO UPDATE SET
       user_id = COALESCE(EXCLUDED.user_id, usage_records.user_id),
       audio_ms = EXCLUDED.audio_ms,
       transcription_units = EXCLUDED.transcription_units,
       answer_tokens = EXCLUDED.answer_tokens,
       entitlement_ms = EXCLUDED.entitlement_ms,
       updated_at = NOW()`,
    [
      sessionId,
      sessionId,
      userId ?? null,
      audioMs,
      transcriptionUnits,
      answerTokens,
      entitlementMs,
    ],
  );
}

export async function persistReview(
  dataSource: DataSource,
  sessionId: string,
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
            feedback = $4
      WHERE id = $1`,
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
  sessionId: string,
): Promise<void> {
  await dataSource.query("DELETE FROM transcript_segments WHERE session_id = $1", [
    sessionId,
  ]);
  await dataSource.query("DELETE FROM session_events WHERE session_id = $1", [
    sessionId,
  ]);
  await dataSource.query("DELETE FROM translations WHERE session_id = $1", [
    sessionId,
  ]);
  await dataSource.query("DELETE FROM session_recordings WHERE session_id = $1", [
    sessionId,
  ]);
}
