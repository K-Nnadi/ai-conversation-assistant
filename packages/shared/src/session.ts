import { z } from "zod";

export const sessionModeSchema = z.enum([
  "interview_practice",
  "technical_qa",
  "meeting",
  "translation",
]);
export type SessionMode = z.infer<typeof sessionModeSchema>;

export const sessionStatusSchema = z.enum([
  "idle",
  "capturing",
  "paused",
  "ended",
  "error",
]);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

export const historyPreferenceSchema = z.enum(["save", "discard"]);
export type HistoryPreference = z.infer<typeof historyPreferenceSchema>;

export const captureConsentSchema = z.object({
  systemAudio: z.literal(true),
  microphone: z.boolean().default(false),
  acknowledgedAt: z.string().datetime(),
});
export type CaptureConsent = z.infer<typeof captureConsentSchema>;

export const sessionConfigSchema = z.object({
  mode: sessionModeSchema,
  history: historyPreferenceSchema,
  sourceLanguage: z.string().min(2).default("auto"),
  readingLanguage: z.string().min(2).default("en"),
  answerLanguage: z.string().min(2).default("en"),
  translationMode: z.enum(["off", "questions", "full"]).default("off"),
  knowledgeSourceIds: z.array(z.string()).default([]),
  captureConsent: captureConsentSchema,
});
export type SessionConfig = z.infer<typeof sessionConfigSchema>;

const allowedTransitions: Record<SessionStatus, readonly SessionStatus[]> = {
  idle: ["capturing", "error"],
  capturing: ["paused", "ended", "error"],
  paused: ["capturing", "ended", "error"],
  ended: ["idle"],
  error: ["idle", "ended"],
};

export function canTransitionSession(
  from: SessionStatus,
  to: SessionStatus,
): boolean {
  return allowedTransitions[from].includes(to);
}

export function transitionSession(
  from: SessionStatus,
  to: SessionStatus,
): SessionStatus {
  if (!canTransitionSession(from, to)) {
    throw new Error(`Invalid session transition: ${from} -> ${to}`);
  }
  return to;
}

export function isCaptureActive(status: SessionStatus): boolean {
  return status === "capturing";
}
