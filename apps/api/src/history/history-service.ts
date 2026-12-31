import type { EntityId } from "../db/ids";
import type { HistoryStore } from "./history-store";
import type { HistoryDetail, HistoryQuery } from "./types";

export class HistoryService {
  constructor(private readonly store: HistoryStore) {}

  list(userId: string, query: HistoryQuery) {
    return this.store.list(userId, query);
  }

  async get(userId: string, sessionId: EntityId): Promise<HistoryDetail> {
    const detail = await this.store.get(userId, sessionId);
    if (!detail) {
      throw new Error("Session not found");
    }
    return detail;
  }

  async rename(
    userId: string,
    sessionId: EntityId,
    name: string,
  ): Promise<HistoryDetail> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a session name.");
    }
    if (trimmed.length > 120) {
      throw new Error("Session names must be 120 characters or fewer.");
    }
    return this.store.rename(userId, sessionId, trimmed);
  }

  async export(userId: string, sessionId: EntityId): Promise<HistoryDetail> {
    return this.get(userId, sessionId);
  }

  async delete(userId: string, sessionId: EntityId): Promise<void> {
    const deleted = await this.store.delete(userId, sessionId);
    if (!deleted) {
      throw new Error("Session not found");
    }
  }

  async recording(userId: string, sessionId: EntityId) {
    const detail = await this.get(userId, sessionId);
    if (!detail.recordAudio) {
      throw new Error("Recording was not enabled for this session.");
    }
    const recording = await this.store.getRecording(userId, sessionId);
    if (!recording) {
      throw new Error("No recording is available for this session.");
    }
    return recording;
  }

  saveRecording(sessionId: EntityId, mimeType: string, bytes: Uint8Array) {
    return this.store.saveRecording(sessionId, mimeType, bytes);
  }

  deleteRecording(sessionId: EntityId) {
    return this.store.deleteRecording(sessionId);
  }

  async deleteRecordingForUser(userId: string, sessionId: EntityId): Promise<void> {
    const detail = await this.get(userId, sessionId);
    if (!detail.recordAudio && !detail.hasRecording) {
      throw new Error("No recording is available for this session.");
    }
    const deleted = await this.store.deleteRecordingForUser(userId, sessionId);
    if (!deleted) {
      throw new Error("Session not found");
    }
  }

  saveReview(
    sessionId: EntityId,
    review: {
      unansweredQuestions: string[];
      followUps: string[];
      feedback: string | null;
    },
  ) {
    return this.store.saveReview(sessionId, review);
  }

  saveSummary(
    sessionId: EntityId,
    summary: { status: string; text: string | null; error: string | null },
  ) {
    return this.store.saveSummary(sessionId, summary);
  }
}
