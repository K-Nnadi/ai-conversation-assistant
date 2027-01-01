import { describe, expect, test } from "bun:test";
import type {
  AnswerGenerateOptions,
  AnswerProvider,
  AnswerResult,
  TranscriptionProvider,
  TranscriptionSession,
  TranscriptionStartOptions,
} from "@conversation-assistant/ai";
import type { DataSource } from "typeorm";
import { EntitlementService } from "../billing/entitlement-service";
import { MemoryEntitlementStore } from "../billing/entitlement-store";
import { ALLOWANCE_EXHAUSTED_MESSAGE, PLANS } from "../billing/plans";
import { SessionHub } from "./session-hub";

class FakeProvider implements TranscriptionProvider {
  readonly name = "fake";
  readonly streaming = true;
  lastOptions: TranscriptionStartOptions | null = null;
  finalText = "final words";

  async start(options: TranscriptionStartOptions): Promise<TranscriptionSession> {
    this.lastOptions = options;
    return {
      sendAudio: (pcm) => {
        if (pcm.byteLength > 0) {
          options.onChunk({
            kind: "partial",
            segmentId: "seg_live",
            text: "partial words",
            startedAtMs: 0,
          });
          options.onChunk({
            kind: "final",
            segmentId: "seg_live",
            text: this.finalText,
            startedAtMs: 0,
            endedAtMs: 100,
          });
        }
      },
      close: async () => undefined,
    };
  }
}

class FakeAnswerProvider implements AnswerProvider {
  readonly name = "fake-answer";
  calls = 0;
  lastOptions: AnswerGenerateOptions | null = null;
  questions: string[] = [];
  styles: Array<AnswerGenerateOptions["answerStyle"]> = [];

  async generate(options: AnswerGenerateOptions): Promise<AnswerResult> {
    this.calls += 1;
    this.lastOptions = options;
    this.questions.push(options.question);
    this.styles.push(options.answerStyle);
    const text =
      options.answerStyle === "full_response"
        ? "I start with the tradeoff, then keep the timeout bounded."
        : "Start with the tradeoff.";
    options.onDelta(text);
    return { text, tokens: 9 };
  }
}

class RecordingDataSource {
  readonly statements: Array<{ sql: string; params: unknown[] }> = [];

  async query(sql: string, params: unknown[] = []): Promise<unknown[]> {
    this.statements.push({ sql, params });
    if (sql.includes("RETURNING id")) {
      return [{ id: 1 }];
    }
    return [];
  }
}

const config = {
  mode: "technical_qa" as const,
  history: "discard" as const,
  captureConsent: {
    systemAudio: true as const,
    microphone: false,
    acknowledgedAt: "2026-12-31T00:00:00.000Z",
  },
};

const saveConfig = {
  ...config,
  history: "save" as const,
};

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 500,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for session events");
    }
    await Bun.sleep(10);
  }
}

describe("session hub", () => {
  test("enforces start pause resume end transitions", async () => {
    const hub = new SessionHub(null, () => new FakeProvider(), () => null);
    const created = await hub.createSession("user_1", "Dev", config);
    expect(created.status).toBe("idle");

    const started = await hub.start(created.id, "user_1");
    expect(started.status).toBe("capturing");

    const paused = await hub.pause(created.id, "user_1");
    expect(paused.status).toBe("paused");

    const resumed = await hub.resume(created.id, "user_1");
    expect(resumed.status).toBe("capturing");

    const ended = await hub.end(created.id, "user_1", false);
    expect(ended.status).toBe("ended");
  });

  test("emits ordered transcript events and resumes after a cursor", async () => {
    const provider = new FakeProvider();
    const hub = new SessionHub(null, () => provider, () => null);
    const created = await hub.createSession("user_1", "Dev", config);
    const received: number[] = [];
    hub.subscribe(created.id, "user_1", (event) => {
      received.push(event.sequence);
    });

    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );

    const replay = hub.replay(created.id, "user_1", 1);
    expect(replay.every((event) => event.sequence > 1)).toBe(true);
    expect(replay.some((event) => event.payload.type === "transcript.final")).toBe(
      true,
    );
    expect(received).toEqual([...received].sort((a, b) => a - b));
  });

  test("does not transcribe audio while paused", async () => {
    const hub = new SessionHub(null, () => new FakeProvider(), () => null);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.pause(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    const events = hub.replay(created.id, "user_1", 0);
    expect(events.some((event) => event.payload.type === "transcript.final")).toBe(
      false,
    );
  });

  test("detects a question and streams answer events in order", async () => {
    const transcription = new FakeProvider();
    transcription.finalText = "How do you handle retries?";
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => transcription, () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    const received: string[] = [];
    hub.subscribe(created.id, "user_1", (event) => {
      received.push(event.payload.type);
    });
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() => received.includes("answer.completed"));

    const types = received.filter((type) =>
      [
        "transcript.final",
        "question.detected",
        "answer.started",
        "answer.delta",
        "answer.completed",
        "session.usage.updated",
      ].includes(type),
    );
    expect(types.indexOf("question.detected")).toBeGreaterThan(
      types.indexOf("transcript.final"),
    );
    expect(types.indexOf("answer.started")).toBeGreaterThan(
      types.indexOf("question.detected"),
    );
    expect(types.lastIndexOf("answer.delta")).toBeGreaterThan(
      types.indexOf("answer.started"),
    );
    expect(types.indexOf("answer.completed")).toBeGreaterThan(
      types.lastIndexOf("answer.delta"),
    );
    const usage = hub
      .replay(created.id, "user_1", 0)
      .filter((event) => event.payload.type === "session.usage.updated")
      .at(-1);
    expect(received.filter((type) => type === "answer.delta").length).toBeGreaterThan(
      0,
    );
    expect(usage?.payload.type).toBe("session.usage.updated");
    if (usage?.payload.type === "session.usage.updated") {
      expect(usage.payload.answerTokens).toBe(9);
    }
  });

  test("does not generate an answer for a statement", async () => {
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => new FakeProvider(), () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await Bun.sleep(30);
    const events = hub.replay(created.id, "user_1", 0);
    expect(answers.calls).toBe(0);
    expect(events.some((event) => event.payload.type === "question.detected")).toBe(
      false,
    );
  });

  test("manual reply uses the latest transcript even when auto-detect misses it", async () => {
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => new FakeProvider(), () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await hub.requestReply(created.id, "user_1");
    const detected = hub
      .replay(created.id, "user_1", 0)
      .find((event) => event.payload.type === "question.detected");
    expect(detected?.payload.type).toBe("question.detected");
    if (detected?.payload.type === "question.detected") {
      expect(detected.payload.manual).toBe(true);
      expect(detected.payload.text).toBe("final words");
    }
    expect(
      hub
        .replay(created.id, "user_1", 0)
        .some((event) => event.payload.type === "answer.completed"),
    ).toBe(true);
  });

  test("uses the selected answer style for the next generated reply", async () => {
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => new FakeProvider(), () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    expect(created.config.answerStyle).toBe("talking_points");
    await hub.start(created.id, "user_1");
    await hub.setAnswerStyle(created.id, "user_1", { answerStyle: "full_response" });
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await hub.requestReply(created.id, "user_1");
    expect(answers.lastOptions?.answerStyle).toBe("full_response");
    const started = hub
      .replay(created.id, "user_1", 0)
      .find((event) => event.payload.type === "answer.started");
    expect(started?.payload.type).toBe("answer.started");
    if (started?.payload.type === "answer.started") {
      expect(started.payload.answerStyle).toBe("full_response");
    }
    const completed = hub
      .replay(created.id, "user_1", 0)
      .find((event) => event.payload.type === "answer.completed");
    expect(completed?.payload.type).toBe("answer.completed");
    if (completed?.payload.type === "answer.completed") {
      expect(completed.payload.answerStyle).toBe("full_response");
    }
  });

  test("switching style generates the other version for the current question", async () => {
    const transcription = new FakeProvider();
    transcription.finalText = "How do you handle retries?";
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => transcription, () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() => answers.calls === 1);
    expect(answers.styles).toEqual(["talking_points"]);

    transcription.finalText = "We shipped the client last week.";
    await hub.ingestAudio(
      created.id,
      "user_1",
      2,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() =>
      hub
        .replay(created.id, "user_1", 0)
        .some(
          (event) =>
            event.payload.type === "transcript.final" &&
            event.payload.text === "We shipped the client last week.",
        ),
    );

    await hub.setAnswerStyle(created.id, "user_1", { answerStyle: "full_response" });
    expect(answers.calls).toBe(2);
    expect(answers.lastOptions?.answerStyle).toBe("full_response");
    expect(answers.lastOptions?.question).toBe("How do you handle retries?");
    const completed = hub
      .replay(created.id, "user_1", 0)
      .filter((event) => event.payload.type === "answer.completed")
      .at(-1);
    expect(completed?.payload.type).toBe("answer.completed");
    if (completed?.payload.type === "answer.completed") {
      expect(completed.payload.answerStyle).toBe("full_response");
      expect(completed.payload.text).toContain("timeout bounded");
    }
    const questions = hub
      .replay(created.id, "user_1", 0)
      .filter((event) => event.payload.type === "question.detected");
    expect(questions).toHaveLength(1);
  });

  test("switching back reuses the saved version without another model call", async () => {
    const transcription = new FakeProvider();
    transcription.finalText = "How do you handle retries?";
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => transcription, () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() => answers.calls === 1);
    await hub.setAnswerStyle(created.id, "user_1", { answerStyle: "full_response" });
    expect(answers.calls).toBe(2);
    await hub.setAnswerStyle(created.id, "user_1", { answerStyle: "talking_points" });
    expect(answers.calls).toBe(2);
    const completed = hub
      .replay(created.id, "user_1", 0)
      .filter((event) => event.payload.type === "answer.completed")
      .at(-1);
    expect(completed?.payload.type).toBe("answer.completed");
    if (completed?.payload.type === "answer.completed") {
      expect(completed.payload.answerStyle).toBe("talking_points");
      expect(completed.payload.text).toBe("Start with the tradeoff.");
    }
    const usage = hub
      .replay(created.id, "user_1", 0)
      .filter((event) => event.payload.type === "session.usage.updated")
      .at(-1);
    expect(usage?.payload.type).toBe("session.usage.updated");
    if (usage?.payload.type === "session.usage.updated") {
      expect(usage.payload.answerTokens).toBe(18);
    }
  });

  test("style switch without a live answer only saves the next reply style", async () => {
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => new FakeProvider(), () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    const updated = await hub.setAnswerStyle(created.id, "user_1", {
      answerStyle: "full_response",
    });
    expect(updated.config.answerStyle).toBe("full_response");
    expect(answers.calls).toBe(0);
  });

  test("style switch while paused only saves the next reply style", async () => {
    const transcription = new FakeProvider();
    transcription.finalText = "How do you handle retries?";
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => transcription, () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() => answers.calls === 1);
    await hub.pause(created.id, "user_1");
    const updated = await hub.setAnswerStyle(created.id, "user_1", {
      answerStyle: "full_response",
    });
    expect(updated.config.answerStyle).toBe("full_response");
    expect(answers.calls).toBe(1);
  });

  test("reply uses the full-response style sent with the request", async () => {
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => new FakeProvider(), () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await hub.requestReply(created.id, "user_1", { answerStyle: "full_response" });
    expect(answers.lastOptions?.answerStyle).toBe("full_response");
    const completed = hub
      .replay(created.id, "user_1", 0)
      .find((event) => event.payload.type === "answer.completed");
    expect(completed?.payload.type).toBe("answer.completed");
    if (completed?.payload.type === "answer.completed") {
      expect(completed.payload.answerStyle).toBe("full_response");
    }
  });

  test("shows a missing-key error instead of inventing a reply", async () => {
    const transcription = new FakeProvider();
    transcription.finalText = "What is your notice period?";
    const hub = new SessionHub(null, () => transcription, () => null);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() =>
      hub
        .replay(created.id, "user_1", 0)
        .some((event) => event.payload.type === "session.error"),
    );
    const events = hub.replay(created.id, "user_1", 0);
    expect(events.some((event) => event.payload.type === "answer.completed")).toBe(
      false,
    );
    const error = events.find((event) => event.payload.type === "session.error");
    expect(error?.payload.type).toBe("session.error");
    if (error?.payload.type === "session.error") {
      expect(error.payload.message).toContain("OpenAI API key");
    }
  });

  test("pause stops new answer generation", async () => {
    const transcription = new FakeProvider();
    transcription.finalText = "How do you handle retries?";
    const answers = new FakeAnswerProvider();
    const hub = new SessionHub(null, () => transcription, () => answers);
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.pause(created.id, "user_1");
    await expect(hub.requestReply(created.id, "user_1")).rejects.toThrow(
      "while the session is capturing",
    );
    expect(answers.calls).toBe(0);
  });

  test("persists live session events and discards them when history is not saved", async () => {
    const saveStore = new RecordingDataSource();
    const transcription = new FakeProvider();
    transcription.finalText = "How do you handle retries?";
    const saveHub = new SessionHub(
      saveStore as unknown as DataSource,
      () => transcription,
      () => new FakeAnswerProvider(),
    );
    const saved = await saveHub.createSession("user_1", "Dev", saveConfig);
    await saveHub.start(saved.id, "user_1");
    await saveHub.ingestAudio(
      saved.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() =>
      saveStore.statements.some(
        (statement) =>
          statement.sql.includes("INSERT INTO session_events") &&
          String(statement.params[3]) === "answer.completed",
      ),
    );
    await saveHub.end(saved.id, "user_1", true);
    expect(
      saveStore.statements.some((statement) =>
        statement.sql.includes("UPDATE session_events SET deleted_at"),
      ),
    ).toBe(false);

    const discardStore = new RecordingDataSource();
    const discardTranscription = new FakeProvider();
    discardTranscription.finalText = "How do you handle retries?";
    const discardHub = new SessionHub(
      discardStore as unknown as DataSource,
      () => discardTranscription,
      () => new FakeAnswerProvider(),
    );
    const discarded = await discardHub.createSession("user_1", "Dev", config);
    await discardHub.start(discarded.id, "user_1");
    await discardHub.ingestAudio(
      discarded.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await waitFor(() =>
      discardStore.statements.some(
        (statement) =>
          statement.sql.includes("INSERT INTO session_events") &&
          String(statement.params[3]) === "answer.completed",
      ),
    );
    await discardHub.end(discarded.id, "user_1", false);
    expect(
      discardStore.statements.some((statement) =>
        statement.sql.includes("UPDATE session_events SET deleted_at"),
      ),
    ).toBe(true);
  });

  test("creates a named draft without starting capture", async () => {
    const hub = new SessionHub(null, () => new FakeProvider(), () => null);
    const created = await hub.createSession("user_1", "Dev", {
      mode: "meeting",
      history: "discard",
    });
    expect(created.status).toBe("idle");
    expect(created.lifecycle).toBe("draft");
    expect(created.config.name).toContain("Meeting");
    expect(created.startedAt).toBeNull();
    await expect(hub.start(created.id, "user_1")).rejects.toThrow(
      "Confirm capture permission",
    );
  });

  test("does not retain raw audio unless recording was enabled", async () => {
    const saved: number[] = [];
    const deleted: number[] = [];
    const hub = new SessionHub(
      null,
      () => new FakeProvider(),
      () => null,
      {
        history: {
          saveRecording: async (sessionId) => {
            saved.push(sessionId);
          },
          deleteRecording: async (sessionId) => {
            deleted.push(sessionId);
          },
          saveSummary: async () => undefined,
        },
      },
    );
    const created = await hub.createSession("user_1", "Dev", {
      ...saveConfig,
    });
    expect(created.config.recordAudio).toBe(false);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    await hub.end(created.id, "user_1", true);
    expect(saved).toEqual([]);
    expect(deleted).toEqual([created.id]);
  });

  test("refuses to start when the entitlement allowance is exhausted", async () => {
    const entitlements = new EntitlementService(new MemoryEntitlementStore());
    await entitlements.consume("user_1", PLANS.free.allowanceMs);
    const hub = new SessionHub(
      null,
      () => new FakeProvider(),
      () => null,
      {},
      entitlements,
    );
    const created = await hub.createSession("user_1", "Dev", config);
    await expect(hub.start(created.id, "user_1")).rejects.toThrow(
      ALLOWANCE_EXHAUSTED_MESSAGE,
    );
  });

  test("stops capture when audio use exhausts the remaining allowance", async () => {
    const entitlements = new EntitlementService(new MemoryEntitlementStore());
    await entitlements.consume("user_1", PLANS.free.allowanceMs - 50);
    const hub = new SessionHub(
      null,
      () => new FakeProvider(),
      () => null,
      {},
      entitlements,
    );
    const created = await hub.createSession("user_1", "Dev", config);
    await hub.start(created.id, "user_1");
    await hub.ingestAudio(
      created.id,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    const ended = hub.getSession(created.id, "user_1");
    expect(ended.status).toBe("ended");
    expect(ended.audioMs).toBeGreaterThan(0);
    expect(ended.entitlementMs).toBe(50);
    const snapshot = await entitlements.snapshot("user_1");
    expect(snapshot.remainingMs).toBe(0);
    expect(snapshot.audioMs).toBeGreaterThan(snapshot.entitlementMs);
  });

  test("restores saved drafts after an API restart", async () => {
    const dataSource = {
      async query(sql: string) {
        if (sql.includes("FROM sessions")) {
          return [
            {
              id: 1,
              user_id: 1,
              auth_subject: "user_1",
              mode: "meeting",
              history: "save",
              name: "Weekly sync",
              description: "",
              source_language: "auto",
              reading_language: "en",
              answer_language: "en",
              translation_mode: "off",
              knowledge_source_ids: [1],
              record_audio: false,
              proceed_without_failed: false,
              proceed_without_context: false,
              audio_device_id: null,
              capture_consent: null,
              lifecycle: "draft",
              created_at: "2026-12-31T00:00:00.000Z",
            },
          ];
        }
        return [];
      },
    };
    const hub = new SessionHub(
      dataSource as unknown as DataSource,
      () => new FakeProvider(),
      () => null,
    );
    await hub.hydrateDrafts();
    const drafts = hub.listDrafts("user_1");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.id).toBe(1);
    expect(drafts[0]?.config.name).toBe("Weekly sync");
    expect(drafts[0]?.config.knowledgeSourceIds).toEqual([1]);
    expect(drafts[0]?.status).toBe("idle");
    expect(hub.listDrafts("user_2")).toEqual([]);
  });

  test("restores an active session after an API restart so realtime auth can succeed", async () => {
    const dataSource = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes("FROM sessions")) {
          return [
            {
              id: 9,
              user_id: 1,
              auth_subject: "user_1",
              mode: "meeting",
              history: "discard",
              name: "Live restart",
              description: "",
              source_language: "auto",
              reading_language: "en",
              answer_language: "en",
              translation_mode: "off",
              knowledge_source_ids: [],
              record_audio: false,
              proceed_without_failed: false,
              proceed_without_context: true,
              audio_device_id: null,
              capture_consent: {
                systemAudio: true,
                microphone: false,
                acknowledgedAt: "2026-12-31T00:00:00.000Z",
              },
              lifecycle: "active",
              status: "capturing",
              started_at: "2026-12-31T00:01:00.000Z",
              created_at: "2026-12-31T00:00:00.000Z",
            },
          ];
        }
        if (sql.includes("FROM session_events") && params?.[0] === 9) {
          return [
            {
              event_id: "evt_started",
              sequence: 1,
              payload: {
                type: "session.started",
                mode: "meeting",
                status: "capturing",
              },
              server_timestamp: "2026-12-31T00:01:00.000Z",
            },
            {
              event_id: "evt_final",
              sequence: 2,
              payload: {
                type: "transcript.final",
                segmentId: "seg_live",
                text: "final words",
                startedAtMs: 0,
                endedAtMs: 100,
              },
              server_timestamp: "2026-12-31T00:01:01.000Z",
            },
          ];
        }
        if (sql.includes("FROM usage_records")) {
          return [
            {
              audio_ms: 1200,
              transcription_units: 2,
              answer_tokens: 0,
              entitlement_ms: 1200,
            },
          ];
        }
        return [];
      },
    };
    const hub = new SessionHub(
      dataSource as unknown as DataSource,
      () => new FakeProvider(),
      () => null,
    );
    await hub.hydrateDrafts();
    const live = hub.getSession(9, "user_1");
    expect(live.status).toBe("capturing");
    expect(live.lifecycle).toBe("active");
    expect(live.audioMs).toBe(1200);
    expect(hub.listDrafts("user_1")).toEqual([]);
    expect(hub.replay(9, "user_1", 0).map((event) => event.sequence)).toEqual([
      1, 2,
    ]);
    await hub.ingestAudio(
      9,
      "user_1",
      1,
      Buffer.from(new Uint8Array(3200)).toString("base64"),
    );
    const replayed = hub.replay(9, "user_1", 2);
    expect(replayed.some((event) => event.payload.type === "transcript.final")).toBe(
      true,
    );
    expect(replayed.every((event) => event.sequence > 2)).toBe(true);
  });

  test("lists only the signed-in user's live sessions", async () => {
    const hub = new SessionHub(null, () => new FakeProvider(), () => null);
    const owned = await hub.createSession("user_1", "Dev", config);
    const other = await hub.createSession("user_2", "Other", config);
    const draft = await hub.createSession("user_1", "Dev", {
      mode: "meeting",
      history: "discard",
    });
    await hub.start(owned.id, "user_1");
    await hub.start(other.id, "user_2");
    await hub.pause(owned.id, "user_1");

    const live = hub.listLiveSessions("user_1");
    expect(live.map((session) => session.id)).toEqual([owned.id]);
    expect(live[0]?.lifecycle).toBe("paused");
    expect(hub.listLiveSessions("user_2").map((session) => session.id)).toEqual([
      other.id,
    ]);
    expect(hub.listDrafts("user_1").map((session) => session.id)).toEqual([
      draft.id,
    ]);

    await hub.end(owned.id, "user_1", false);
    expect(hub.listLiveSessions("user_1")).toEqual([]);
  });
});
