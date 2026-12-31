import { z } from "zod";
import {
  TRANSCRIPT_CHANNELS,
  TRANSCRIPT_ENCODING,
  TRANSCRIPT_SAMPLE_RATE,
} from "@conversation-assistant/shared";

export const audioUplinkSchema = z.object({
  type: z.literal("audio"),
  sequence: z.number().int().positive(),
  sampleRate: z.literal(TRANSCRIPT_SAMPLE_RATE).default(TRANSCRIPT_SAMPLE_RATE),
  channels: z.literal(TRANSCRIPT_CHANNELS).default(TRANSCRIPT_CHANNELS),
  encoding: z.literal(TRANSCRIPT_ENCODING).default(TRANSCRIPT_ENCODING),
  payload: z.string().min(1),
});
export type AudioUplink = z.infer<typeof audioUplinkSchema>;

export const ackMessageSchema = z.object({
  type: z.literal("ack"),
  sequence: z.number().int().nonnegative(),
});
export type AckMessage = z.infer<typeof ackMessageSchema>;

export const resumeMessageSchema = z.object({
  type: z.literal("resume"),
  lastAcknowledgedSequence: z.number().int().nonnegative(),
});
export type ResumeMessage = z.infer<typeof resumeMessageSchema>;

export const authMessageSchema = z.object({
  type: z.literal("auth"),
  token: z.string().min(1),
});
export type AuthMessage = z.infer<typeof authMessageSchema>;

export const clientRealtimeMessageSchema = z.discriminatedUnion("type", [
  audioUplinkSchema,
  ackMessageSchema,
  resumeMessageSchema,
]);
export type ClientRealtimeMessage = z.infer<typeof clientRealtimeMessageSchema>;

export const AUDIO_UPLINK_QUEUE_LIMIT = 40;
