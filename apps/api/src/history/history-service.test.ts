import { describe, expect, test } from "bun:test";
import { HistoryService } from "./history-service";
import { MemoryHistoryStore } from "./history-store";
import type { HistoryDetail } from "./types";

function session(
  overrides: Partial<HistoryDetail> & { id: string; userId?: string },
): HistoryDetail & { userId: string; retainHistory: boolean } {
  return {
    userId: "user_1",
    retainHistory: true,
    name: "Untitled session",
    description: "",
    mode: "technical_qa",
    status: "ended",
    lifecycle: "completed",
    startedAt: "2026-12-30T10:00:00.000Z",
    endedAt: "2026-12-30T10:20:00.000Z",
    durationMs: 20 * 60 * 1000,
    recordAudio: false,
    hasRecording: false,
    sourceLanguage: "auto",
    readingLanguage: "en",
    answerLanguage: "en",
    translationMode: "off",
    transcript: [],
    translations: [],
    questions: [],
    answers: [],
    sources: [],
    summary: null,
    summaryStatus: "absent",
    summaryError: null,
    feedback: null,
    unansweredQuestions: [],
    followUps: [],
    ...overrides,
  };
}

describe("session history", () => {
  test("searches and filters saved sessions", async () => {
    const store = new MemoryHistoryStore();
    store.seed(
      session({
        id: "sess_a",
        name: "Payments interview",
        transcript: [{ segmentId: "1", text: "How do retries work?", startedAtMs: 0 }],
        questions: [{ questionId: "q1", text: "How do retries work?", manual: false }],
      }),
    );
    store.seed(
      session({
        id: "sess_b",
        name: "Design review",
        mode: "meeting",
        durationMs: 5 * 60 * 1000,
        hasRecording: true,
        recordAudio: true,
        transcript: [{ segmentId: "2", text: "Ship the dashboard", startedAtMs: 0 }],
      }),
    );
    const history = new HistoryService(store);

    const search = await history.list("user_1", { q: "retries" });
    expect(search.map((item) => item.id)).toEqual(["sess_a"]);

    const byQuestion = await history.list("user_1", { q: "dashboard" });
    expect(byQuestion.map((item) => item.id)).toEqual(["sess_b"]);

    const filtered = await history.list("user_1", { mode: "meeting" });
    expect(filtered.map((item) => item.id)).toEqual(["sess_b"]);

    const recorded = await history.list("user_1", { recording: "recorded" });
    expect(recorded.map((item) => item.id)).toEqual(["sess_b"]);

    const byDuration = await history.list("user_1", { sort: "duration" });
    expect(byDuration.map((item) => item.id)).toEqual(["sess_a", "sess_b"]);
  });

  test("renames, exports, and deletes a session", async () => {
    const store = new MemoryHistoryStore();
    store.seed(session({ id: "sess_a", name: "Old name" }));
    const history = new HistoryService(store);

    const renamed = await history.rename("user_1", "sess_a", "New name");
    expect(renamed.name).toBe("New name");

    const exported = await history.export("user_1", "sess_a");
    expect(exported.name).toBe("New name");
    expect(exported.translations).toEqual([]);
    expect(exported.summary).toBeNull();
    expect(exported.feedback).toBeNull();
    expect(exported.unansweredQuestions).toEqual([]);
    expect(exported.followUps).toEqual([]);

    await history.delete("user_1", "sess_a");
    await expect(history.get("user_1", "sess_a")).rejects.toThrow("Session not found");
  });

  test("does not return audio unless recording was enabled", async () => {
    const store = new MemoryHistoryStore();
    store.seed(session({ id: "sess_a", recordAudio: false }));
    await store.saveRecording("sess_a", "audio/wav", new Uint8Array([1, 2, 3]));
    const history = new HistoryService(store);
    await expect(history.recording("user_1", "sess_a")).rejects.toThrow(
      "Recording was not enabled",
    );
  });

  test("reports a missing recording when recording was enabled", async () => {
    const store = new MemoryHistoryStore();
    store.seed(session({ id: "sess_a", recordAudio: true, hasRecording: false }));
    const history = new HistoryService(store);
    await expect(history.recording("user_1", "sess_a")).rejects.toThrow(
      "No recording is available",
    );
  });

  test("deletes a recording without deleting the transcript", async () => {
    const store = new MemoryHistoryStore();
    store.seed(
      session({
        id: "sess_a",
        recordAudio: true,
        hasRecording: true,
        transcript: [{ segmentId: "1", text: "Keep this line", startedAtMs: 0 }],
      }),
    );
    await store.saveRecording("sess_a", "audio/wav", new Uint8Array([1, 2, 3]));
    const history = new HistoryService(store);
    await history.deleteRecordingForUser("user_1", "sess_a");
    const detail = await history.get("user_1", "sess_a");
    expect(detail.hasRecording).toBe(false);
    expect(detail.transcript[0]?.text).toBe("Keep this line");
  });

  test("hides another user's session", async () => {
    const store = new MemoryHistoryStore();
    store.seed(session({ id: "sess_a", userId: "user_1" }));
    const history = new HistoryService(store);
    await expect(history.get("user_2", "sess_a")).rejects.toThrow("Session not found");
    await expect(history.rename("user_2", "sess_a", "Nope")).rejects.toThrow(
      "Session not found",
    );
    await expect(history.delete("user_2", "sess_a")).rejects.toThrow("Session not found");
  });
});
