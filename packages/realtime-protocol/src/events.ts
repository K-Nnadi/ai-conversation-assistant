import { z } from "zod";
import {
  answerStyleSchema,
  sessionModeSchema,
  sessionStatusSchema,
} from "@conversation-assistant/shared";

export const sessionEventNameSchema = z.enum([
  "session.started",
  "session.paused",
  "session.resumed",
  "transcript.partial",
  "transcript.final",
  "translation.partial",
  "translation.final",
  "question.detected",
  "answer.started",
  "answer.delta",
  "answer.completed",
  "session.usage.updated",
  "session.ended",
  "session.error",
]);
export type SessionEventName = z.infer<typeof sessionEventNameSchema>;

export const INTERIM_EVENT_NAMES = [
  "transcript.partial",
  "translation.partial",
  "answer.delta",
] as const satisfies readonly SessionEventName[];

export function isInterimEvent(name: SessionEventName): boolean {
  return (INTERIM_EVENT_NAMES as readonly string[]).includes(name);
}

export function shouldPersistEvent(name: SessionEventName): boolean {
  return !isInterimEvent(name);
}

const transcriptPayloadSchema = z.object({
  segmentId: z.string(),
  text: z.string(),
  language: z.string().optional(),
  startedAtMs: z.number().nonnegative(),
  endedAtMs: z.number().nonnegative().optional(),
});

const translationPayloadSchema = z.object({
  segmentId: z.string(),
  sourceLanguage: z.string(),
  targetLanguage: z.string(),
  text: z.string(),
  uncertain: z.boolean().default(false),
});

export const sessionEventPayloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("session.started"),
    mode: sessionModeSchema,
    status: sessionStatusSchema,
  }),
  z.object({
    type: z.literal("session.paused"),
    status: z.literal("paused"),
  }),
  z.object({
    type: z.literal("session.resumed"),
    status: z.literal("capturing"),
  }),
  transcriptPayloadSchema.extend({ type: z.literal("transcript.partial") }),
  transcriptPayloadSchema.extend({ type: z.literal("transcript.final") }),
  translationPayloadSchema.extend({ type: z.literal("translation.partial") }),
  translationPayloadSchema.extend({ type: z.literal("translation.final") }),
  z.object({
    type: z.literal("question.detected"),
    questionId: z.string(),
    text: z.string(),
    confidence: z.number().min(0).max(1),
    manual: z.boolean(),
  }),
  z.object({
    type: z.literal("answer.started"),
    answerId: z.string(),
    questionId: z.string(),
    answerStyle: answerStyleSchema.optional(),
  }),
  z.object({
    type: z.literal("answer.delta"),
    answerId: z.string(),
    delta: z.string(),
  }),
  z.object({
    type: z.literal("answer.completed"),
    answerId: z.string(),
    questionId: z.string().optional(),
    text: z.string(),
    sources: z
      .array(
        z.object({
          sourceId: z.coerce.number().int().positive(),
          title: z.string(),
          url: z.string().nullable(),
          excerpt: z.string(),
        }),
      )
      .optional(),
    knowledgeMissing: z.boolean().optional(),
    answerStyle: answerStyleSchema.optional(),
  }),
  z.object({
    type: z.literal("session.usage.updated"),
    audioMs: z.number().nonnegative(),
    transcriptionUnits: z.number().nonnegative(),
    translationUnits: z.number().nonnegative(),
    answerTokens: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("session.ended"),
    status: z.literal("ended"),
    retainHistory: z.boolean(),
  }),
  z.object({
    type: z.literal("session.error"),
    code: z.string(),
    message: z.string(),
  }),
]);
export type SessionEventPayload = z.infer<typeof sessionEventPayloadSchema>;

export const sessionEventEnvelopeSchema = z
  .object({
    sessionId: z.coerce.number().int().positive(),
    eventId: z.string().min(1),
    sequence: z.number().int().positive(),
    serverTimestamp: z.string().datetime(),
    payload: sessionEventPayloadSchema,
  })
  .superRefine((value, ctx) => {
    if (value.payload.type !== value.payload.type) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "payload type mismatch",
      });
    }
  });
export type SessionEventEnvelope = z.infer<typeof sessionEventEnvelopeSchema>;

export const resumeCursorSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
  lastAcknowledgedSequence: z.number().int().nonnegative(),
});
export type ResumeCursor = z.infer<typeof resumeCursorSchema>;

export function eventsAfterCursor<T extends { sequence: number }>(
  events: readonly T[],
  lastAcknowledgedSequence: number,
): T[] {
  return events.filter((event) => event.sequence > lastAcknowledgedSequence);
}
