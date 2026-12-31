import type { DataSource } from "typeorm";
import { resolveUserId } from "../db/persist";
import type { EntityId } from "../db/ids";
import type {
  HistoryDetail,
  HistoryListItem,
  HistoryQuery,
  HistoryRecording,
} from "./types";

export interface HistoryStore {
  list(userId: string, query: HistoryQuery): Promise<HistoryListItem[]>;
  get(userId: string, sessionId: EntityId): Promise<HistoryDetail | null>;
  rename(userId: string, sessionId: EntityId, name: string): Promise<HistoryDetail>;
  delete(userId: string, sessionId: EntityId): Promise<boolean>;
  getRecording(
    userId: string,
    sessionId: EntityId,
  ): Promise<HistoryRecording | null>;
  saveRecording(
    sessionId: EntityId,
    mimeType: string,
    bytes: Uint8Array,
  ): Promise<void>;
  deleteRecording(sessionId: EntityId): Promise<void>;
  saveSummary(
    sessionId: EntityId,
    summary: {
      status: string;
      text: string | null;
      error: string | null;
    },
  ): Promise<void>;
  saveReview(
    sessionId: EntityId,
    review: {
      unansweredQuestions: string[];
      followUps: string[];
      feedback: string | null;
    },
  ): Promise<void>;
  deleteRecordingForUser(userId: string, sessionId: EntityId): Promise<boolean>;
}

export class MemoryHistoryStore implements HistoryStore {
  readonly sessions = new Map<
    EntityId,
    HistoryDetail & { userId: string; retainHistory: boolean }
  >();
  readonly recordings = new Map<EntityId, HistoryRecording>();

  seed(
    session: HistoryDetail & { userId: string; retainHistory?: boolean },
  ): void {
    this.sessions.set(session.id, {
      ...session,
      retainHistory: session.retainHistory ?? true,
    });
  }

  async list(userId: string, query: HistoryQuery): Promise<HistoryListItem[]> {
    const needle = query.q?.trim().toLowerCase() ?? "";
    return [...this.sessions.values()]
      .filter((session) => session.userId === userId && session.retainHistory)
      .filter((session) => (query.mode ? session.mode === query.mode : true))
      .filter((session) =>
        query.recording === "recorded" ? session.hasRecording : true,
      )
      .filter((session) =>
        query.recording === "transcript_only" ? !session.hasRecording : true,
      )
      .filter((session) =>
        query.from ? (session.endedAt ?? session.startedAt ?? "") >= query.from : true,
      )
      .filter((session) =>
        query.to ? (session.endedAt ?? session.startedAt ?? "") <= query.to : true,
      )
      .filter((session) => {
        if (!needle) {
          return true;
        }
        const haystack = [
          session.name,
          session.description,
          ...session.transcript.map((line) => line.text),
          ...session.questions.map((question) => question.text),
          ...session.answers.map((answer) => answer.text),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(needle);
      })
      .sort((left, right) =>
        query.sort === "duration"
          ? (right.durationMs ?? 0) - (left.durationMs ?? 0)
          : (right.endedAt ?? "").localeCompare(left.endedAt ?? ""),
      )
      .map(toListItem);
  }

  async get(userId: string, sessionId: EntityId): Promise<HistoryDetail | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.userId !== userId || !session.retainHistory) {
      return null;
    }
    return {
      ...session,
      hasRecording: this.recordings.has(sessionId),
    };
  }

  async rename(
    userId: string,
    sessionId: EntityId,
    name: string,
  ): Promise<HistoryDetail> {
    const session = await this.get(userId, sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    const stored = this.sessions.get(sessionId);
    if (!stored) {
      throw new Error("Session not found");
    }
    stored.name = name;
    return { ...stored, hasRecording: this.recordings.has(sessionId) };
  }

  async delete(userId: string, sessionId: EntityId): Promise<boolean> {
    const session = this.sessions.get(sessionId);
    if (!session || session.userId !== userId) {
      return false;
    }
    this.sessions.delete(sessionId);
    this.recordings.delete(sessionId);
    return true;
  }

  async getRecording(
    userId: string,
    sessionId: EntityId,
  ): Promise<HistoryRecording | null> {
    const session = await this.get(userId, sessionId);
    if (!session || !session.recordAudio) {
      return null;
    }
    return this.recordings.get(sessionId) ?? null;
  }

  async saveRecording(
    sessionId: EntityId,
    mimeType: string,
    bytes: Uint8Array,
  ): Promise<void> {
    this.recordings.set(sessionId, { mimeType, bytes });
    const session = this.sessions.get(sessionId);
    if (session) {
      session.hasRecording = true;
    }
  }

  async deleteRecording(sessionId: EntityId): Promise<void> {
    this.recordings.delete(sessionId);
    const session = this.sessions.get(sessionId);
    if (session) {
      session.hasRecording = false;
    }
  }

  async deleteRecordingForUser(
    userId: string,
    sessionId: EntityId,
  ): Promise<boolean> {
    const session = await this.get(userId, sessionId);
    if (!session) {
      return false;
    }
    await this.deleteRecording(sessionId);
    return true;
  }

  async saveReview(
    sessionId: EntityId,
    review: {
      unansweredQuestions: string[];
      followUps: string[];
      feedback: string | null;
    },
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }
    session.unansweredQuestions = review.unansweredQuestions;
    session.followUps = review.followUps;
    session.feedback = review.feedback;
  }

  async saveSummary(
    sessionId: EntityId,
    summary: { status: string; text: string | null; error: string | null },
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }
    session.summaryStatus = summary.status;
    session.summary = summary.text;
    session.summaryError = summary.error;
  }
}

export class PostgresHistoryStore implements HistoryStore {
  constructor(private readonly dataSource: DataSource) {}

  async list(userId: string, query: HistoryQuery): Promise<HistoryListItem[]> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return [];
    }
    const params: unknown[] = [userPk];
    const clauses = [
      "s.user_id = $1",
      "s.retain_history = TRUE",
      "s.ended_at IS NOT NULL",
      "s.deleted_at IS NULL",
    ];

    if (query.mode) {
      params.push(query.mode);
      clauses.push(`s.mode = $${params.length}`);
    }
    if (query.recording === "recorded") {
      clauses.push(
        `EXISTS(SELECT 1 FROM session_recordings r WHERE r.session_id = s.id AND r.deleted_at IS NULL)`,
      );
    }
    if (query.recording === "transcript_only") {
      clauses.push(
        `NOT EXISTS(SELECT 1 FROM session_recordings r WHERE r.session_id = s.id AND r.deleted_at IS NULL)`,
      );
    }
    if (query.from) {
      params.push(query.from);
      clauses.push(`s.ended_at >= $${params.length}`);
    }
    if (query.to) {
      params.push(query.to);
      clauses.push(`s.ended_at <= $${params.length}`);
    }
    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      const index = params.length;
      clauses.push(`(
        s.name ILIKE $${index}
        OR s.description ILIKE $${index}
        OR EXISTS (
          SELECT 1 FROM transcript_segments t
           WHERE t.session_id = s.id AND t.deleted_at IS NULL AND t.text ILIKE $${index}
        )
        OR EXISTS (
          SELECT 1 FROM session_events e
           WHERE e.session_id = s.id
             AND e.deleted_at IS NULL
             AND e.name IN ('question.detected', 'answer.completed')
             AND e.payload::text ILIKE $${index}
        )
      )`);
    }

    const rows = (await this.dataSource.query(
      `SELECT s.id, s.name, s.description, s.mode, s.status, s.lifecycle, s.started_at, s.ended_at,
              s.duration_ms, s.record_audio,
              EXISTS(SELECT 1 FROM session_recordings r WHERE r.session_id = s.id AND r.deleted_at IS NULL) AS has_recording
         FROM sessions s
        WHERE ${clauses.join(" AND ")}
        ORDER BY ${query.sort === "duration" ? "s.duration_ms DESC NULLS LAST" : "s.ended_at DESC"}`,
      params,
    )) as SessionListRow[];
    return rows.map(listFromRow);
  }

  async get(userId: string, sessionId: EntityId): Promise<HistoryDetail | null> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return null;
    }
    const rows = (await this.dataSource.query(
      `SELECT s.*,
              EXISTS(SELECT 1 FROM session_recordings r WHERE r.session_id = s.id AND r.deleted_at IS NULL) AS has_recording
         FROM sessions s
        WHERE s.id = $1 AND s.user_id = $2 AND s.retain_history = TRUE AND s.deleted_at IS NULL`,
      [sessionId, userPk],
    )) as SessionDetailRow[];
    const row = rows[0];
    if (!row) {
      return null;
    }

    const transcripts = (await this.dataSource.query(
      `SELECT segment_id, text, started_at_ms
         FROM transcript_segments
        WHERE session_id = $1 AND deleted_at IS NULL
        ORDER BY started_at_ms, created_at`,
      [sessionId],
    )) as Array<{ segment_id: string; text: string; started_at_ms: number }>;

    const events = (await this.dataSource.query(
      `SELECT name, payload FROM session_events
        WHERE session_id = $1 AND deleted_at IS NULL
        ORDER BY sequence`,
      [sessionId],
    )) as Array<{ name: string; payload: Record<string, unknown> }>;

    const translations = (await this.dataSource.query(
      `SELECT segment_id, text, target_language
         FROM translations
        WHERE session_id = $1 AND deleted_at IS NULL
        ORDER BY created_at`,
      [sessionId],
    )) as Array<{
      segment_id: string | null;
      text: string;
      target_language: string | null;
    }>;

    const questions = events
      .filter((event) => event.name === "question.detected")
      .map((event) => ({
        questionId: String(event.payload.questionId ?? ""),
        text: String(event.payload.text ?? ""),
        manual: Boolean(event.payload.manual),
      }));
    const answers = events
      .filter((event) => event.name === "answer.completed")
      .map((event) => ({
        answerId: String(event.payload.answerId ?? ""),
        questionId:
          typeof event.payload.questionId === "string"
            ? event.payload.questionId
            : null,
        text: String(event.payload.text ?? ""),
        sources: Array.isArray(event.payload.sources)
          ? event.payload.sources.map((source) => {
              const item = source as Record<string, unknown>;
              return {
                sourceId: Number(item.sourceId ?? 0),
                title: String(item.title ?? ""),
                url: typeof item.url === "string" ? item.url : null,
                excerpt: String(item.excerpt ?? ""),
              };
            })
          : [],
        knowledgeMissing: Boolean(event.payload.knowledgeMissing),
      }));
    const eventTranslations = events
      .filter((event) => event.name === "translation.final")
      .map((event) => ({
        segmentId:
          typeof event.payload.segmentId === "string"
            ? event.payload.segmentId
            : null,
        text: String(event.payload.text ?? ""),
        targetLanguage:
          typeof event.payload.targetLanguage === "string"
            ? event.payload.targetLanguage
            : null,
      }));

    const sourceRows = (await this.dataSource.query(
      `SELECT s.id, s.kind, s.title, s.source_url, s.status, s.version, s.fetched_at,
              v.id AS version_id, v.title AS version_title, v.source_url AS version_url,
              v.fetched_at AS version_fetched_at, v.version AS frozen_version,
              v.extracted_text AS version_text, s.extracted_text
         FROM session_knowledge_sources sk
         JOIN knowledge_sources s ON s.id = sk.source_id
         LEFT JOIN knowledge_source_versions v ON v.id = sk.version_id
        WHERE sk.session_id = $1 AND sk.deleted_at IS NULL AND s.deleted_at IS NULL`,
      [sessionId],
    )) as Array<Record<string, unknown>>;

    return {
      ...listFromRow(row),
      sourceLanguage: row.source_language ?? "auto",
      readingLanguage: row.reading_language ?? "en",
      answerLanguage: row.answer_language ?? "en",
      translationMode: row.translation_mode ?? "off",
      transcript: transcripts.map((line) => ({
        segmentId: line.segment_id,
        text: line.text,
        startedAtMs: line.started_at_ms,
      })),
      translations:
        translations.length > 0
          ? translations.map((item) => ({
              segmentId: item.segment_id,
              text: item.text,
              targetLanguage: item.target_language,
            }))
          : eventTranslations,
      questions,
      answers,
      sources: sourceRows.map((source) => {
        const excerptSource =
          typeof source.version_text === "string"
            ? source.version_text
            : typeof source.extracted_text === "string"
              ? source.extracted_text
              : null;
        return {
          id: Number(source.id),
          title: String(source.version_title ?? source.title ?? ""),
          kind: String(source.kind ?? "file"),
          sourceUrl:
            (source.version_url as string | null) ??
            (source.source_url as string | null),
          status: String(source.status ?? ""),
          version: Number(source.frozen_version ?? source.version ?? 0),
          fetchedAt: source.version_fetched_at
            ? toIso(source.version_fetched_at as Date | string)
            : source.fetched_at
              ? toIso(source.fetched_at as Date | string)
              : null,
          excerpt: excerptSource ? excerptSource.slice(0, 280) : null,
        };
      }),
      summary: row.summary,
      summaryStatus: row.summary_status,
      summaryError: row.summary_error,
      feedback: row.feedback,
      unansweredQuestions: Array.isArray(row.unanswered_questions)
        ? row.unanswered_questions.map(String)
        : [],
      followUps: Array.isArray(row.follow_ups)
        ? row.follow_ups.map(String)
        : [],
    };
  }

  async rename(
    userId: string,
    sessionId: EntityId,
    name: string,
  ): Promise<HistoryDetail> {
    const updated = (await this.dataSource.query(
      `UPDATE sessions SET name = $3, updated_at = NOW()
        WHERE id = $1 AND user_id = $2 AND retain_history = TRUE AND deleted_at IS NULL
        RETURNING id`,
      [sessionId, (await resolveUserId(this.dataSource, userId)) ?? 0, name],
    )) as Array<{ id: number }>;
    if (updated.length === 0) {
      throw new Error("Session not found");
    }
    const detail = await this.get(userId, sessionId);
    if (!detail) {
      throw new Error("Session not found");
    }
    return detail;
  }

  async delete(userId: string, sessionId: EntityId): Promise<boolean> {
    const rows = (await this.dataSource.query(
      `UPDATE sessions SET deleted_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
        RETURNING id`,
      [sessionId, (await resolveUserId(this.dataSource, userId)) ?? 0],
    )) as Array<{ id: number }>;
    return rows.length > 0;
  }

  async getRecording(
    userId: string,
    sessionId: EntityId,
  ): Promise<HistoryRecording | null> {
    const rows = (await this.dataSource.query(
      `SELECT r.mime_type, r.audio
         FROM session_recordings r
         JOIN sessions s ON s.id = r.session_id
        WHERE r.session_id = $1
          AND s.user_id = $2
          AND s.retain_history = TRUE
          AND s.record_audio = TRUE
          AND r.deleted_at IS NULL
          AND s.deleted_at IS NULL`,
      [sessionId, (await resolveUserId(this.dataSource, userId)) ?? 0],
    )) as Array<{ mime_type: string; audio: Buffer }>;
    const row = rows[0];
    if (!row) {
      return null;
    }
    return { mimeType: row.mime_type, bytes: new Uint8Array(row.audio) };
  }

  async saveRecording(
    sessionId: EntityId,
    mimeType: string,
    bytes: Uint8Array,
  ): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO session_recordings (session_id, mime_type, byte_size, audio)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (session_id) WHERE deleted_at IS NULL DO UPDATE SET
         mime_type = EXCLUDED.mime_type,
         byte_size = EXCLUDED.byte_size,
         audio = EXCLUDED.audio,
         updated_at = NOW()`,
      [sessionId, mimeType, bytes.byteLength, Buffer.from(bytes)],
    );
  }

  async deleteRecording(sessionId: EntityId): Promise<void> {
    await this.dataSource.query(
      `UPDATE session_recordings SET deleted_at = NOW(), updated_at = NOW()
        WHERE session_id = $1 AND deleted_at IS NULL`,
      [sessionId],
    );
  }

  async saveSummary(
    sessionId: EntityId,
    summary: { status: string; text: string | null; error: string | null },
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE sessions
          SET summary_status = $2, summary = $3, summary_error = $4, updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NULL`,
      [sessionId, summary.status, summary.text, summary.error],
    );
  }

  async saveReview(
    sessionId: EntityId,
    review: {
      unansweredQuestions: string[];
      followUps: string[];
      feedback: string | null;
    },
  ): Promise<void> {
    await this.dataSource.query(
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

  async deleteRecordingForUser(
    userId: string,
    sessionId: EntityId,
  ): Promise<boolean> {
    const detail = await this.get(userId, sessionId);
    if (!detail) {
      return false;
    }
    await this.deleteRecording(sessionId);
    return true;
  }
}

interface SessionListRow {
  id: number;
  name: string;
  description: string;
  mode: string;
  status: string;
  lifecycle?: string;
  started_at: Date | string | null;
  ended_at: Date | string | null;
  duration_ms?: number | null;
  record_audio: boolean;
  has_recording: boolean;
}

interface SessionDetailRow extends SessionListRow {
  source_language?: string;
  reading_language?: string;
  answer_language?: string;
  translation_mode?: string;
  summary: string | null;
  summary_status: string;
  summary_error: string | null;
  feedback: string | null;
  unanswered_questions: unknown;
  follow_ups?: unknown;
}

function listFromRow(row: SessionListRow): HistoryListItem {
  const startedAt = toIso(row.started_at);
  const endedAt = toIso(row.ended_at);
  const durationMs =
    row.duration_ms ??
    (startedAt && endedAt
      ? Math.max(0, new Date(endedAt).getTime() - new Date(startedAt).getTime())
      : null);
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description,
    mode: row.mode,
    status: row.status,
    lifecycle: row.lifecycle ?? "completed",
    startedAt,
    endedAt,
    durationMs,
    recordAudio: row.record_audio,
    hasRecording: Boolean(row.has_recording),
  };
}

function toIso(value: Date | string | null): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toListItem(
  session: HistoryDetail & { userId: string },
): HistoryListItem {
  return {
    id: session.id,
    name: session.name,
    description: session.description,
    mode: session.mode,
    status: session.status,
    lifecycle: session.lifecycle,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationMs: session.durationMs,
    recordAudio: session.recordAudio,
    hasRecording: session.hasRecording,
  };
}
