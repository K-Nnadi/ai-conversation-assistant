import "reflect-metadata";
import { Column, Entity } from "typeorm";
import { BaseDbEntity } from "./base-db.entity";

@Entity({ name: "users" })
export class UserEntity extends BaseDbEntity {
  @Column({ name: "auth_subject", type: "text", unique: true })
  authSubject!: string;

  @Column({ name: "display_name", type: "text" })
  displayName!: string;
}

@Entity({ name: "sessions" })
export class SessionEntity extends BaseDbEntity {
  @Column({ name: "user_id", type: "int" })
  userId!: number;

  @Column({ type: "text" })
  status!: string;

  @Column({ type: "text" })
  mode!: string;

  @Column({ type: "text" })
  history!: string;

  @Column({ name: "source_language", type: "text" })
  sourceLanguage!: string;

  @Column({ name: "capture_consent", type: "jsonb", nullable: true })
  captureConsent!: Record<string, unknown> | null;

  @Column({ name: "retain_history", type: "boolean" })
  retainHistory!: boolean;

  @Column({ name: "started_at", type: "timestamptz", nullable: true })
  startedAt!: Date | null;

  @Column({ name: "ended_at", type: "timestamptz", nullable: true })
  endedAt!: Date | null;

  @Column({ type: "text" })
  name!: string;

  @Column({ type: "text" })
  description!: string;

  @Column({ name: "record_audio", type: "boolean" })
  recordAudio!: boolean;

  @Column({ name: "interview_role", type: "text", default: "" })
  interviewRole!: string;

  @Column({ name: "interview_role_family", type: "text", default: "" })
  interviewRoleFamily!: string;

  @Column({ name: "answer_style", type: "text", default: "talking_points" })
  answerStyle!: string;
}

@Entity({ name: "session_events" })
export class SessionEventEntity extends BaseDbEntity {
  @Column({ name: "session_id", type: "int" })
  sessionId!: number;

  @Column({ name: "event_id", type: "text" })
  eventId!: string;

  @Column({ type: "int" })
  sequence!: number;

  @Column({ type: "text" })
  name!: string;

  @Column({ type: "jsonb" })
  payload!: Record<string, unknown>;

  @Column({ name: "server_timestamp", type: "timestamptz" })
  serverTimestamp!: Date;
}

@Entity({ name: "transcript_segments" })
export class TranscriptSegmentEntity extends BaseDbEntity {
  @Column({ name: "session_id", type: "int" })
  sessionId!: number;

  @Column({ name: "segment_id", type: "text" })
  segmentId!: string;

  @Column({ type: "text" })
  text!: string;

  @Column({ type: "text", nullable: true })
  language!: string | null;

  @Column({ name: "started_at_ms", type: "int" })
  startedAtMs!: number;

  @Column({ name: "ended_at_ms", type: "int", nullable: true })
  endedAtMs!: number | null;

  @Column({ name: "is_final", type: "boolean" })
  isFinal!: boolean;
}

@Entity({ name: "usage_records" })
export class UsageRecordEntity extends BaseDbEntity {
  @Column({ name: "session_id", type: "int" })
  sessionId!: number;

  @Column({ name: "audio_ms", type: "int" })
  audioMs!: number;

  @Column({ name: "transcription_units", type: "int" })
  transcriptionUnits!: number;

  @Column({ name: "answer_tokens", type: "int" })
  answerTokens!: number;

  @Column({ name: "user_id", type: "int", nullable: true })
  userId!: number | null;

  @Column({ name: "entitlement_ms", type: "int" })
  entitlementMs!: number;
}

@Entity({ name: "knowledge_sources" })
export class KnowledgeSourceEntity extends BaseDbEntity {
  @Column({ name: "user_id", type: "int" })
  userId!: number;

  @Column({ type: "text" })
  kind!: string;

  @Column({ type: "text" })
  title!: string;

  @Column({ type: "text" })
  status!: string;
}

@Entity({ name: "knowledge_chunks" })
export class KnowledgeChunkEntity extends BaseDbEntity {
  @Column({ name: "source_id", type: "int" })
  sourceId!: number;

  @Column({ name: "chunk_index", type: "int" })
  chunkIndex!: number;

  @Column({ type: "text" })
  text!: string;
}

@Entity({ name: "knowledge_source_versions" })
export class KnowledgeSourceVersionEntity extends BaseDbEntity {
  @Column({ name: "source_id", type: "int" })
  sourceId!: number;

  @Column({ type: "int" })
  version!: number;

  @Column({ type: "text" })
  checksum!: string;

  @Column({ type: "text" })
  title!: string;
}

@Entity({ name: "session_knowledge_sources" })
export class SessionKnowledgeSourceEntity extends BaseDbEntity {
  @Column({ name: "session_id", type: "int" })
  sessionId!: number;

  @Column({ name: "source_id", type: "int" })
  sourceId!: number;

  @Column({ name: "version_id", type: "int", nullable: true })
  versionId!: number | null;
}

@Entity({ name: "translations" })
export class TranslationEntity extends BaseDbEntity {
  @Column({ name: "session_id", type: "int" })
  sessionId!: number;

  @Column({ type: "text" })
  text!: string;
}

@Entity({ name: "session_recordings" })
export class SessionRecordingEntity extends BaseDbEntity {
  @Column({ name: "session_id", type: "int", unique: true })
  sessionId!: number;

  @Column({ name: "mime_type", type: "text" })
  mimeType!: string;

  @Column({ name: "byte_size", type: "int" })
  byteSize!: number;
}

@Entity({ name: "entitlements" })
export class EntitlementEntity extends BaseDbEntity {
  @Column({ name: "user_id", type: "int", unique: true })
  userId!: number;

  @Column({ type: "text" })
  plan!: string;

  @Column({ type: "text" })
  status!: string;

  @Column({ name: "allowance_ms", type: "int" })
  allowanceMs!: number;

  @Column({ name: "consumed_ms", type: "int" })
  consumedMs!: number;

  @Column({ name: "audio_ms", type: "int" })
  audioMs!: number;
}

@Entity({ name: "billing_events" })
export class BillingEventEntity extends BaseDbEntity {
  @Column({ name: "stripe_event_id", type: "text", unique: true })
  stripeEventId!: string;

  @Column({ type: "text" })
  type!: string;

  @Column({ type: "text" })
  status!: string;

  @Column({ type: "jsonb" })
  payload!: Record<string, unknown>;
}
