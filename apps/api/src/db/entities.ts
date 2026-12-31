import "reflect-metadata";
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
} from "typeorm";

@Entity({ name: "users" })
export class UserEntity {
  @PrimaryColumn("text")
  id!: string;

  @Column({ name: "display_name", type: "text" })
  displayName!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}

@Entity({ name: "sessions" })
export class SessionEntity {
  @PrimaryColumn("text")
  id!: string;

  @Column({ name: "user_id", type: "text" })
  userId!: string;

  @Column({ type: "text" })
  status!: string;

  @Column({ type: "text" })
  mode!: string;

  @Column({ type: "text" })
  history!: string;

  @Column({ name: "source_language", type: "text" })
  sourceLanguage!: string;

  @Column({ name: "capture_consent", type: "jsonb" })
  captureConsent!: Record<string, unknown>;

  @Column({ name: "retain_history", type: "boolean" })
  retainHistory!: boolean;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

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
}

@Entity({ name: "session_events" })
export class SessionEventEntity {
  @PrimaryColumn("text")
  id!: string;

  @Column({ name: "session_id", type: "text" })
  sessionId!: string;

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
export class TranscriptSegmentEntity {
  @PrimaryColumn("text")
  id!: string;

  @Column({ name: "session_id", type: "text" })
  sessionId!: string;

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
export class UsageRecordEntity {
  @PrimaryColumn("text")
  id!: string;

  @Column({ name: "session_id", type: "text" })
  sessionId!: string;

  @Column({ name: "audio_ms", type: "int" })
  audioMs!: number;

  @Column({ name: "transcription_units", type: "int" })
  transcriptionUnits!: number;

  @Column({ name: "answer_tokens", type: "int" })
  answerTokens!: number;

  @Column({ name: "user_id", type: "text", nullable: true })
  userId!: string | null;

  @Column({ name: "entitlement_ms", type: "int" })
  entitlementMs!: number;
}

@Entity({ name: "entitlements" })
export class EntitlementEntity {
  @PrimaryColumn({ name: "user_id", type: "text" })
  userId!: string;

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
export class BillingEventEntity {
  @PrimaryColumn("text")
  id!: string;

  @Column({ type: "text" })
  type!: string;

  @Column({ type: "text" })
  status!: string;

  @Column({ type: "jsonb" })
  payload!: Record<string, unknown>;
}
