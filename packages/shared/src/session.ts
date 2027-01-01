import { z } from "zod";

export const sessionModeSchema = z.enum([
  "interview_practice",
  "live_assistance",
  "technical_qa",
  "meeting",
  "translation",
]);
export type SessionMode = z.infer<typeof sessionModeSchema>;

export const INTERVIEW_ROLE_OPTIONS = [
  "Software engineer",
  "Frontend engineer",
  "Backend engineer",
  "Full-stack engineer",
  "Mobile engineer",
  "Data engineer",
  "Data scientist / ML engineer",
  "DevOps / SRE",
  "Security engineer",
  "QA / test engineer",
  "Product manager",
  "Product designer",
  "Engineering manager",
  "Other",
] as const;
export type InterviewRoleOption = (typeof INTERVIEW_ROLE_OPTIONS)[number];

export function isInterviewMode(mode: SessionMode): boolean {
  return mode === "interview_practice" || mode === "live_assistance";
}

export const sessionStatusSchema = z.enum([
  "idle",
  "capturing",
  "paused",
  "ended",
  "error",
]);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

export const sessionLifecycleSchema = z.enum([
  "draft",
  "ready",
  "active",
  "paused",
  "processing",
  "completed",
  "cancelled",
  "failed",
]);
export type SessionLifecycle = z.infer<typeof sessionLifecycleSchema>;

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
  name: z.string().trim().max(120).default(""),
  description: z.string().trim().max(2000).default(""),
  sourceLanguage: z.string().min(2).default("auto"),
  readingLanguage: z.string().min(2).default("en"),
  answerLanguage: z.string().min(2).default("en"),
  translationMode: z.enum(["off", "questions", "full"]).default("off"),
  knowledgeSourceIds: z.array(z.coerce.number().int().positive()).default([]),
  recordAudio: z.boolean().default(false),
  proceedWithoutFailedSources: z.boolean().default(false),
  proceedWithoutContext: z.boolean().default(false),
  audioDeviceId: z.string().trim().max(240).nullable().optional(),
  interviewRole: z.string().trim().max(120).default(""),
  captureConsent: captureConsentSchema.optional(),
});
export type SessionConfig = z.infer<typeof sessionConfigSchema>;

export const sessionDraftPatchSchema = sessionConfigSchema
  .omit({ captureConsent: true })
  .partial()
  .extend({
    captureConsent: captureConsentSchema.optional(),
  });
export type SessionDraftPatch = z.infer<typeof sessionDraftPatchSchema>;

export const SESSION_MODE_LABELS: Record<SessionMode, string> = {
  interview_practice: "Interview practice",
  live_assistance: "Permitted live assistance",
  technical_qa: "Technical Q&A",
  meeting: "Meeting",
  translation: "Translation",
};

export function generateSessionTitle(
  mode: SessionMode,
  at: Date = new Date(),
): string {
  const day = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${SESSION_MODE_LABELS[mode]} · ${day}`;
}

export function resolveSessionName(
  name: string | undefined,
  mode: SessionMode,
  at: Date = new Date(),
): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || generateSessionTitle(mode, at);
}

const allowedTransitions: Record<SessionStatus, readonly SessionStatus[]> = {
  idle: ["capturing", "error", "ended"],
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

export function lifecycleFromStatus(
  status: SessionStatus,
  options: { ready?: boolean; retainHistory?: boolean; started?: boolean } = {},
): SessionLifecycle {
  switch (status) {
    case "capturing":
      return "active";
    case "paused":
      return "paused";
    case "error":
      return "failed";
    case "ended":
      if (!options.started) {
        return "cancelled";
      }
      return options.retainHistory === false ? "cancelled" : "completed";
    default:
      return options.ready ? "ready" : "draft";
  }
}
