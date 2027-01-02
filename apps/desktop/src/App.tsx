import {
  Button,
  Group,
  ScrollArea,
  Select,
  Slider,
  Switch,
  Text,
  Title,
  useMantineColorScheme,
} from "@mantine/core";
import {
  ANSWER_STYLE_LABELS,
  answerCardTitle,
  clampMeter,
  proseFromAnswer,
  talkingPointsFromAnswer,
  uniqueAnswerSources,
  type AnswerStyle,
} from "@conversation-assistant/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  closeOverlay,
  drainPcmFrames,
  getCaptureSnapshot,
  listOutputDevices,
  onCaptureUpdate,
  pauseCapture,
  resumeCapture,
  startCapture,
  stopCapture,
  type CaptureSnapshot,
  type OutputDevice,
} from "./capture";
import {
  getEntitlement,
  getPlans,
  startCheckout,
  type BillingPlan,
  type EntitlementSnapshot,
} from "./billing-client";
import { EntitlementExhaustedModal } from "./EntitlementExhaustedModal";
import {
  isAllowanceExhaustedSignal,
  isEntitlementExhausted,
} from "./entitlement-gate";
import { attachSessionSource, createDraft, updateDraft } from "./api";
import { loadAnswerStyle, saveAnswerStyle } from "./answer-style";
import { HistoryPanel } from "./HistoryPanel";
import { PreparePanel } from "./PreparePanel";
import { loadPrepState, savePrepState, type PrepState } from "./prep-state";
import { StartMaterialsPrompt } from "./StartMaterialsPrompt";
import { SessionClient } from "./session-client";
import { logDesktopError } from "./session-log";
import { SettingsPanel } from "./SettingsPanel";
import {
  applySessionEvent,
  emptyTranscriptState,
  resetTranscriptState,
  showAnswerStyle,
  transcriptAnswerForQuestion,
  type TranscriptViewState,
} from "./transcript";

const idleSnapshot: CaptureSnapshot = {
  status: "idle",
  deviceId: null,
  deviceName: null,
  rms: 0,
  peak: 0,
  framesCaptured: 0,
  overruns: 0,
  pcmOverruns: 0,
  sampleRate: 16000,
  error: null,
};

function statusLabel(status: CaptureSnapshot["status"]): string {
  switch (status) {
    case "capturing":
      return "Listening";
    case "paused":
      return "Paused";
    case "error":
      return "Error";
    default:
      return "Idle";
  }
}

function statusMark(status: CaptureSnapshot["status"]): string {
  switch (status) {
    case "capturing":
      return "●";
    case "paused":
      return "❚❚";
    case "error":
      return "!";
    default:
      return "○";
  }
}

export function App() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const [opacity, setOpacity] = useState(92);
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<CaptureSnapshot>(idleSnapshot);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptViewState>(emptyTranscriptState);
  const [linkStatus, setLinkStatus] = useState("offline");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [entitlement, setEntitlement] = useState<EntitlementSnapshot | null>(null);
  const [billingPlans, setBillingPlans] = useState<BillingPlan[]>([]);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingBusy, setBillingBusy] = useState(false);
  const [view, setView] = useState<"live" | "prepare" | "history">("live");
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [livePane, setLivePane] = useState<"answers" | "transcript">("answers");
  const [answerStyle, setAnswerStyle] = useState<AnswerStyle>(() => loadAnswerStyle());
  const [prep, setPrep] = useState<PrepState>(() => loadPrepState());
  const prepRef = useRef(prep);
  prepRef.current = prep;
  const saveHistory = prep.saveHistory;
  const clientRef = useRef<SessionClient | null>(null);
  const pumpRef = useRef<number | null>(null);
  const allowanceStopRef = useRef(false);
  const stopForAllowanceRef = useRef<() => Promise<void>>(async () => undefined);

  function updatePrep(next: PrepState) {
    prepRef.current = next;
    setPrep(next);
  }

  async function refreshEntitlement() {
    try {
      setEntitlement(await getEntitlement());
    } catch (error) {
      setBillingError(error instanceof Error ? error.message : String(error));
    }
  }

  async function refreshPlans() {
    try {
      setBillingPlans(await getPlans());
    } catch (error) {
      logDesktopError("billing catalog failed", { error });
    }
  }

  async function openCheckout(plan: "session_pass" | "pro") {
    setBillingBusy(true);
    try {
      const checkout = await startCheckout(plan);
      window.open(checkout.url, "_blank", "noopener,noreferrer");
      setBillingError(null);
    } catch (error) {
      setBillingError(error instanceof Error ? error.message : String(error));
    } finally {
      setBillingBusy(false);
    }
  }

  useEffect(() => {
    savePrepState(prep);
  }, [prep]);

  async function refreshDevices() {
    const listed = await listOutputDevices();
    setDevices(listed);
    setDeviceId((current) => {
      if (current && listed.some((device) => device.id === current)) {
        return current;
      }
      return listed.find((device) => device.isDefault)?.id ?? listed[0]?.id ?? null;
    });
  }

  useEffect(() => {
    void refreshEntitlement();
    void refreshPlans();
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        await refreshDevices();
        setSnapshot(await getCaptureSnapshot());
        unlisten = await onCaptureUpdate(setSnapshot);
      } catch (error) {
        logDesktopError("overlay startup failed", { error });
        setSnapshot({
          ...idleSnapshot,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return () => {
      unlisten?.();
      stopPump();
      void clientRef.current?.end(false);
    };
  }, []);

  const meterWidth = useMemo(
    () => `${Math.round(clampMeter(snapshot.peak) * 100)}%`,
    [snapshot.peak],
  );

  function stopPump() {
    if (pumpRef.current !== null) {
      window.clearInterval(pumpRef.current);
      pumpRef.current = null;
    }
  }

  function startPump() {
    stopPump();
    pumpRef.current = window.setInterval(() => {
      void (async () => {
        try {
          const frames = await drainPcmFrames();
          for (const frame of frames) {
            clientRef.current?.sendPcm(frame.pcmBase64);
          }
        } catch (error) {
          logDesktopError("PCM drain failed", { error });
        }
      })();
    }, 80);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setSessionError(null);
    try {
      await action();
    } catch (error) {
      logDesktopError("session action failed", { error });
      const message = error instanceof Error ? error.message : String(error);
      setSessionError(message);
      if (isAllowanceExhaustedSignal(message)) {
        void stopForAllowanceRef.current();
      }
    } finally {
      setBusy(false);
    }
  }

  async function stopLiveSessionForAllowance() {
    if (allowanceStopRef.current) {
      return;
    }
    allowanceStopRef.current = true;
    stopPump();
    try {
      setSnapshot(await stopCapture());
    } catch (error) {
      logDesktopError("stop capture after allowance exhausted failed", { error });
      setSnapshot(idleSnapshot);
    }
    try {
      await clientRef.current?.end(prepRef.current.saveHistory);
    } catch (error) {
      logDesktopError("end session after allowance exhausted failed", { error });
    }
    clientRef.current = null;
    setLinkStatus("offline");
    updatePrep({ ...prepRef.current, draftId: null });
    setMaterialsOpen(false);
    await refreshEntitlement();
    allowanceStopRef.current = false;
  }
  stopForAllowanceRef.current = stopLiveSessionForAllowance;

  async function handleStart(sourceIds = prepRef.current.selectedSourceIds) {
    if (isEntitlementExhausted(entitlement)) {
      setMaterialsOpen(false);
      await refreshEntitlement();
      return;
    }
    await run(async () => {
      const currentPrep = prepRef.current;
      setTranscript(resetTranscriptState());
      setSessionError(null);
      const client = new SessionClient(
        (event) => {
          setTranscript((current) => applySessionEvent(current, event));
          if (
            event.payload.type === "session.error" &&
            isAllowanceExhaustedSignal(event.payload.code)
          ) {
            void stopForAllowanceRef.current();
          }
        },
        setLinkStatus,
      );
      clientRef.current = client;
      const draftBody = {
        mode: currentPrep.mode,
        history: currentPrep.saveHistory ? "save" : "discard",
        name: currentPrep.name,
        description: currentPrep.description,
        sourceLanguage: currentPrep.sourceLanguage,
        readingLanguage: currentPrep.readingLanguage,
        answerLanguage: currentPrep.answerLanguage,
        translationMode: currentPrep.translationMode,
        interviewRole: currentPrep.interviewRole,
        interviewRoleFamily: currentPrep.interviewRoleFamily,
        answerStyle,
        recordAudio: currentPrep.recordAudio,
        proceedWithoutFailedSources: currentPrep.proceedWithoutFailedSources,
        proceedWithoutContext: currentPrep.proceedWithoutContext,
        audioDeviceId: deviceId,
        knowledgeSourceIds: sourceIds,
      };
      let draft;
      try {
        draft = currentPrep.draftId
          ? await updateDraft(currentPrep.draftId, draftBody)
          : await createDraft(draftBody);
      } catch (error) {
        logDesktopError("draft update failed; creating a new draft", {
          draftId: currentPrep.draftId,
          error,
        });
        draft = await createDraft(draftBody);
      }
      for (const sourceId of sourceIds) {
        if (!draft.config.knowledgeSourceIds.includes(sourceId)) {
          draft = await attachSessionSource(draft.id, { sourceId });
        }
      }
      updatePrep({
        ...currentPrep,
        draftId: draft.id,
        name: draft.config.name,
        selectedSourceIds: draft.config.knowledgeSourceIds,
      });
      setMaterialsOpen(false);
      await client.startExisting(draft.id, {
        captureConsent: {
          systemAudio: true,
          microphone: false,
          acknowledgedAt: new Date().toISOString(),
        },
        audioDeviceId: deviceId,
        proceedWithoutFailedSources: currentPrep.proceedWithoutFailedSources,
        proceedWithoutContext: currentPrep.proceedWithoutContext,
      });
      setSnapshot(await startCapture(deviceId ?? undefined));
      startPump();
      await refreshEntitlement();
    });
  }

  async function handlePauseOrResume() {
    await run(async () => {
      if (snapshot.status === "paused") {
        if (isEntitlementExhausted(entitlement)) {
          await stopLiveSessionForAllowance();
          return;
        }
        await clientRef.current?.resume();
        setSnapshot(await resumeCapture());
        startPump();
      } else {
        stopPump();
        setSnapshot(await pauseCapture());
        await clientRef.current?.pause();
      }
    });
  }

  async function handleStop() {
    await run(async () => {
      stopPump();
      setSnapshot(await stopCapture());
      await clientRef.current?.end(saveHistory);
      clientRef.current = null;
      setLinkStatus("offline");
      updatePrep({ ...prepRef.current, draftId: null });
      await refreshEntitlement();
    });
  }

  async function handleReply() {
    if (isEntitlementExhausted(entitlement)) {
      return;
    }
    await run(async () => {
      await clientRef.current?.setAnswerStyle(answerStyle);
      await clientRef.current?.reply(answerStyle);
    });
  }

  async function handleAnswerStyle(next: AnswerStyle) {
    if (next === answerStyle) {
      return;
    }
    setAnswerStyle(next);
    saveAnswerStyle(next);
    const liveAnswer =
      snapshot.status === "capturing" &&
      Boolean(transcript.question) &&
      Boolean(transcript.answer.answerId || transcript.answer.text);
    if (liveAnswer) {
      setTranscript((current) => showAnswerStyle(current, next));
    }
    if (!clientRef.current) {
      return;
    }
    const applyStyle = async () => {
      await clientRef.current?.setAnswerStyle(next);
    };
    if (liveAnswer) {
      await run(applyStyle);
      return;
    }
    try {
      await applyStyle();
    } catch (error) {
      logDesktopError("answer style update failed", { error });
      setSessionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleClose() {
    stopPump();
    try {
      await clientRef.current?.end(saveHistory);
    } catch (error) {
      logDesktopError("session end on close failed", { error });
      // Session may already be offline.
    }
    clientRef.current = null;
    try {
      await closeOverlay();
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : String(error));
    }
  }

  const capturing = snapshot.status === "capturing";
  const paused = snapshot.status === "paused";
  const active = capturing || paused;
  const entitlementExhausted = isEntitlementExhausted(entitlement);

  useEffect(() => {
    if (!entitlementExhausted) {
      return;
    }
    setMaterialsOpen(false);
    if (capturing || paused) {
      void stopForAllowanceRef.current();
    }
    const timer = window.setInterval(() => {
      void refreshEntitlement();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [entitlementExhausted, capturing, paused]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      if (view !== "live") {
        setView("live");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, view]);

  const dark = colorScheme === "dark";
  const fullyOpaque = opacity >= 100;
  const startBlockedReason = entitlementExhausted
    ? "Assistance time is used up. Buy more time to start another session."
    : !consent
      ? "Turn on permission to capture this audio to enable Start."
      : devices.length === 0
        ? "Choose an output device before starting."
        : busy
          ? "Wait for the current action to finish."
          : capturing || paused
            ? "A session is already running. Pause or stop it first."
            : null;
  const replyBlockedReason = entitlementExhausted
    ? "Assistance time is used up. Replies stay blocked until more time is added."
    : !capturing
      ? "Start capture to request a reply."
      : transcript.lines.length === 0
        ? "A reply needs at least one transcript line."
        : busy
          ? "Wait for the current action to finish."
          : null;

  return (
    <div className="overlay-shell">
      <div
        className={dark ? "overlay-card is-dark" : "overlay-card is-light"}
        style={{
          opacity: opacity / 100,
          background: fullyOpaque
            ? dark
              ? "rgb(16, 20, 24)"
              : "rgb(244, 247, 246)"
            : dark
              ? "rgba(16, 20, 24, 0.92)"
              : "rgba(244, 247, 246, 0.94)",
          backdropFilter: fullyOpaque ? "none" : undefined,
          color: dark ? "#f5f5f7" : "#1c1c1e",
        }}
      >
        <Group
          justify="space-between"
          align="flex-start"
          px="md"
          pt="md"
          pb="xs"
          className="drag-region overlay-header"
          data-tauri-drag-region
          wrap="nowrap"
        >
          <div className="overlay-header-title" data-tauri-drag-region>
            <Title order={3} className="nav-title" data-tauri-drag-region>
              Assistant
            </Title>
            <Text size="xs" c="dimmed" data-tauri-drag-region>
              {view === "prepare"
                ? "Session preparation"
                : view === "history"
                  ? "Session history"
                  : "Live conversation"}
            </Text>
          </div>
          <Group gap={6} className="header-actions" wrap="nowrap" justify="flex-end">
            <span
              className={`status-pill status-${snapshot.status}`}
              role="status"
              aria-live="polite"
            >
              <span className="status-mark" aria-hidden="true">
                {statusMark(snapshot.status)}
              </span>
              <span className="visually-hidden">Status: </span>
              {statusLabel(snapshot.status)}
            </span>
            <button
              type="button"
              className={`gear-button${view === "prepare" && !settingsOpen ? " is-active" : ""}`}
              aria-label="Prepare, open preparation"
              title="Prepare, open preparation"
              aria-pressed={view === "prepare" && !settingsOpen}
              onClick={() => {
                setSettingsOpen(false);
                setView("prepare");
              }}
            >
              <span className="gear-glyph" aria-hidden="true">
                ✎
              </span>
              <span className="gear-label">Prepare</span>
            </button>
            <button
              type="button"
              className={`gear-button${view === "history" && !settingsOpen ? " is-active" : ""}`}
              aria-label="History, open history"
              title="History, open history"
              aria-pressed={view === "history" && !settingsOpen}
              onClick={() => {
                setSettingsOpen(false);
                setView("history");
              }}
            >
              <span className="gear-glyph" aria-hidden="true">
                ☰
              </span>
              <span className="gear-label">History</span>
            </button>
            <button
              type="button"
              className={`gear-button${settingsOpen ? " is-active" : ""}`}
              aria-label="Settings, open settings"
              title={
                active
                  ? "Settings, stop the session to open settings"
                  : "Settings, open settings"
              }
              aria-pressed={settingsOpen}
              aria-disabled={active}
              aria-describedby={active ? "settings-disabled-reason" : undefined}
              onClick={() => {
                if (!active) {
                  setSettingsOpen(true);
                }
              }}
            >
              <span className="gear-glyph" aria-hidden="true">
                ⚙
              </span>
              <span className="gear-label">Settings</span>
            </button>
            <button
              type="button"
              className="gear-button close-button"
              aria-label="Close, close overlay"
              title="Close, close overlay"
              onClick={() => {
                void handleClose();
              }}
            >
              <span className="gear-glyph" aria-hidden="true">
                ×
              </span>
              <span className="gear-label">Close</span>
            </button>
            {active ? (
              <span id="settings-disabled-reason" className="visually-hidden">
                Stop the session to open settings.
              </span>
            ) : null}
          </Group>
        </Group>

        {settingsOpen ? (
          <SettingsPanel onClose={() => setSettingsOpen(false)} />
        ) : view === "prepare" ? (
          <PreparePanel
            prep={prep}
            disabled={active}
            audioReady={devices.length > 0 && Boolean(deviceId)}
            onChange={updatePrep}
          />
        ) : view === "history" ? (
          <HistoryPanel />
        ) : (
          <div className="ios-scroll">
            <Text className="footnote" mb="sm">
              Capture starts after you confirm permission and press Start. Start
              asks for the session name, session type, the role field and role
              when needed, and whether any material can assist this session. Audio is streamed
              for transcription. Raw audio is kept only if you enable recording.
            </Text>

            <div className="ios-section">
              <div className="section-label">Audio</div>
              <div className="grouped">
                <div className="grouped-row">
                  <Select
                    label="Output"
                    variant="unstyled"
                    placeholder={devices.length ? "Select a device" : "No output devices"}
                    data={devices.map((device) => ({
                      value: device.id,
                      label: device.isDefault ? `${device.name} (default)` : device.name,
                    }))}
                    value={deviceId}
                    onChange={(value) => {
                      if (value) {
                        setDeviceId(value);
                      }
                    }}
                    disabled={active || devices.length === 0}
                    searchable
                    onDropdownOpen={() => {
                      void refreshDevices();
                    }}
                  />
                </div>
                <div className="grouped-row">
                  <Group justify="space-between" mb={6}>
                    <Text size="sm" id="audio-level-label">
                      Level
                    </Text>
                    <Text size="xs" className="meter-value">
                      {Math.round(clampMeter(snapshot.peak) * 100)}%
                    </Text>
                  </Group>
                  <div
                    className="meter-track"
                    role="meter"
                    aria-labelledby="audio-level-label"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(clampMeter(snapshot.peak) * 100)}
                    aria-valuetext={`${Math.round(clampMeter(snapshot.peak) * 100)} percent`}
                  >
                    <div className="meter-fill" style={{ width: meterWidth }} />
                  </div>
                </div>
              </div>
              {devices.length === 0 ? (
                <Text className="footnote" c="orange">
                  No playback device is available yet.
                </Text>
              ) : null}
            </div>

            <div className="live-session">
              <div className="live-session-head">
                <Text className="live-session-title">
                  {prep.name.trim() || "Live session"}
                </Text>
                <Text size="xs" className="live-session-meta">
                  {linkStatus}
                  {transcript.usageAudioMs
                    ? ` · ${formatClock(transcript.usageAudioMs)}`
                    : ""}
                </Text>
              </div>
              <div className="live-tabs" role="tablist" aria-label="Live session">
                <button
                  type="button"
                  role="tab"
                  className={livePane === "answers" ? "is-active" : ""}
                  aria-selected={livePane === "answers"}
                  onClick={() => setLivePane("answers")}
                >
                  Answers
                </button>
                <button
                  type="button"
                  role="tab"
                  className={livePane === "transcript" ? "is-active" : ""}
                  aria-selected={livePane === "transcript"}
                  onClick={() => setLivePane("transcript")}
                >
                  Transcript
                </button>
              </div>
              {livePane === "answers" ? (
                <>
                  <section className="live-card" aria-label="Detected question">
                    <div className="card-kicker">Detected question</div>
                    {transcript.question ? (
                      <p className="question-line">{transcript.question.text}</p>
                    ) : (
                      <p className="empty-line">
                        {capturing
                          ? "A question appears here when one is detected, or use Reply."
                          : "Detected questions appear here."}
                      </p>
                    )}
                  </section>
                  <section className="live-card" aria-label="Reply style">
                    <div className="card-kicker">Reply style</div>
                    <div
                      className="style-toggle"
                      role="radiogroup"
                      aria-label="Choose talking points or a full response"
                    >
                      {(["talking_points", "full_response"] as const).map((style) => (
                        <button
                          key={style}
                          type="button"
                          role="radio"
                          className={answerStyle === style ? "is-active" : ""}
                          aria-checked={answerStyle === style}
                          onClick={() => {
                            void handleAnswerStyle(style);
                          }}
                        >
                          {ANSWER_STYLE_LABELS[style]}
                        </button>
                      ))}
                    </div>
                    <p className="empty-line">
                      Switching style generates the other version for the current
                      question. Both styles are detailed enough to speak for about
                      30 seconds to 2 minutes. Talking points stay in bullets. A
                      full response is written prose.
                    </p>
                  </section>
                  <section
                    className="live-card"
                    aria-label={answerCardTitle(
                      transcript.answer.answerId
                        ? transcript.answer.answerStyle
                        : answerStyle,
                    )}
                  >
                    <div className="card-kicker-row">
                      <div className="card-kicker">
                        {answerCardTitle(
                          transcript.answer.answerId
                            ? transcript.answer.answerStyle
                            : answerStyle,
                        )}
                      </div>
                      <button
                        type="button"
                        className="reply-button"
                        onClick={() => {
                          void handleReply();
                        }}
                        disabled={
                          entitlementExhausted ||
                          !capturing ||
                          busy ||
                          transcript.lines.length === 0
                        }
                        title={replyBlockedReason ?? "Reply, request a suggested reply"}
                        aria-label="Reply, request a suggested reply"
                      >
                        Reply
                      </button>
                    </div>
                    <AnswerBody
                      text={
                        transcript.answer.streaming
                          ? transcript.answer.draft
                          : transcript.answer.text || transcript.answer.draft
                      }
                      style={
                        transcript.answer.answerId
                          ? transcript.answer.answerStyle
                          : answerStyle
                      }
                      streaming={transcript.answer.streaming}
                      empty={
                        transcript.error
                          ? transcript.error
                          : answerStyle === "full_response"
                            ? "A generated full response needs an OpenAI key on this machine."
                            : "Generated talking points need an OpenAI key on this machine."
                      }
                      error={Boolean(transcript.error) && !transcript.answer.draft}
                    />
                    {!transcript.answer.streaming &&
                    transcript.answer.sources.length > 0 ? (
                      <div className="source-row" aria-label="Sources">
                        <span className="source-label">Sources</span>
                        {uniqueAnswerSources(transcript.answer.sources).map((source) => (
                          <span key={source.sourceId} className="source-chip">
                            {source.title}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {!transcript.answer.streaming &&
                    transcript.answer.knowledgeMissing ? (
                      <p className="empty-line">
                        Selected knowledge did not contain evidence for this answer.
                      </p>
                    ) : null}
                  </section>
                </>
              ) : (
                <section className="live-card" aria-label="Transcript">
                  <ScrollArea className="transcript-scroll" type="auto">
                    {transcript.lines.length === 0 &&
                    !transcript.partial &&
                    transcript.questions.length === 0 ? (
                      <Text size="sm" c="dimmed">
                        {capturing ? "Listening…" : "Transcript appears here."}
                      </Text>
                    ) : null}
                    {transcript.lines.map((line) => (
                      <Text key={line.segmentId} size="sm" className="transcript-bubble">
                        {line.text}
                      </Text>
                    ))}
                    {transcript.partial ? (
                      <Text size="sm" className="transcript-bubble partial">
                        {transcript.partial.text}
                      </Text>
                    ) : null}
                    {transcript.questions.length > 0 ? (
                      <div className="transcript-conversation" aria-label="Questions and answers">
                        {transcript.questions.map((question) => {
                          const answer = transcriptAnswerForQuestion(
                            question.questionId,
                            transcript.answers,
                            transcript.question?.questionId ?? null,
                            transcript.answer.answerStyle,
                          );
                          return (
                            <div key={question.questionId} className="history-chat">
                              <div className="history-chat-row incoming">
                                <Text size="sm" className="history-chat-bubble incoming">
                                  {question.text}
                                </Text>
                              </div>
                              {answer ? (
                                <div className="history-chat-row outgoing">
                                  <div className="history-chat-bubble outgoing">
                                    <AnswerBody
                                      text={answer.text}
                                      style={answer.answerStyle}
                                      streaming={answer.streaming}
                                      empty=""
                                      error={false}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <Text size="xs" c="dimmed" className="history-chat-note">
                                  No answer yet.
                                </Text>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </ScrollArea>
                </section>
              )}
            </div>

            <div className="ios-section">
              <div className="section-label">Allowance</div>
              <div className="grouped">
                <div className="grouped-row">
                  <Text size="sm">
                    {entitlement
                      ? `${entitlement.planName}: ${entitlement.remainingMinutes} min remaining`
                      : "Checking remaining allowance…"}
                  </Text>
                  {entitlement ? (
                    <Text size="xs" c="dimmed">
                      Audio metered {Math.round(entitlement.audioMs / 1000)}s ·
                      entitlement used {Math.round(entitlement.entitlementMs / 1000)}s
                    </Text>
                  ) : null}
                </div>
                <div className="grouped-row">
                  <Group gap="xs">
                    <Button
                      size="xs"
                      variant="light"
                      disabled={busy || billingBusy || active || entitlementExhausted}
                      onClick={() => {
                        void openCheckout("session_pass");
                      }}
                    >
                      Session pass
                    </Button>
                    <Button
                      size="xs"
                      variant="light"
                      disabled={busy || billingBusy || active || entitlementExhausted}
                      onClick={() => {
                        void openCheckout("pro");
                      }}
                    >
                      Pro
                    </Button>
                    <Button
                      size="xs"
                      variant="subtle"
                      disabled={busy}
                      onClick={() => {
                        void refreshEntitlement();
                      }}
                    >
                      Refresh
                    </Button>
                  </Group>
                </div>
              </div>
              {billingError ? (
                <Text className="footnote" c="orange" role="alert">
                  {billingError}
                </Text>
              ) : (
                <Text className="footnote">
                  Checkout uses Stripe on the server. Payment is confirmed by webhook,
                  not by the overlay.
                </Text>
              )}
            </div>

            <div className="ios-section">
              <div className="section-label">Session</div>
              <div className="grouped">
                <div className="grouped-row">
                  <Switch
                    label="I have permission to capture this audio"
                    checked={consent}
                    onChange={(event) => setConsent(event.currentTarget.checked)}
                    disabled={active}
                  />
                </div>
                <div className="grouped-row">
                  <Switch
                    label="Save transcript history"
                    checked={saveHistory}
                    onChange={(event) =>
                      updatePrep({ ...prep, saveHistory: event.currentTarget.checked })
                    }
                    disabled={active}
                  />
                </div>
                <div className="grouped-row">
                  <Switch
                    label="Keep a recording of this session"
                    checked={prep.recordAudio}
                    onChange={(event) =>
                      updatePrep({ ...prep, recordAudio: event.currentTarget.checked })
                    }
                    disabled={active}
                  />
                </div>
                <div className="grouped-row">
                  <Text size="sm">
                    {prep.name.trim() || "Untitled session"}
                    {` · ${prep.mode.replaceAll("_", " ")}`}
                    {prep.draftId ? " · draft saved" : ""}
                  </Text>
                  <Text size="xs" c="dimmed">
                    Open Prepare to name the session and index materials.
                  </Text>
                </div>
                <div className="grouped-row">
                  <Switch
                    label="Dark appearance"
                    checked={dark}
                    onChange={(event) =>
                      setColorScheme(event.currentTarget.checked ? "dark" : "light")
                    }
                  />
                </div>
                <div className="grouped-row">
                  <label className="field-label" id="overlay-opacity-label">
                    Opacity {opacity}%
                  </label>
                  <Slider
                    id="overlay-opacity"
                    min={40}
                    max={100}
                    value={opacity}
                    onChange={setOpacity}
                    label={(value) => `${value}%`}
                    thumbLabel={`Opacity ${opacity}%`}
                    thumbProps={{ "aria-labelledby": "overlay-opacity-label" }}
                  />
                </div>
              </div>
            </div>

            <Text className="footnote">
              {snapshot.framesCaptured} frames
              {snapshot.overruns ? ` · ${snapshot.overruns} overruns` : ""}
              {snapshot.deviceName ? ` · ${snapshot.deviceName}` : ""}
            </Text>
            {snapshot.error ? (
              <Text size="sm" c="red" mt="xs" role="alert">
                {snapshot.error}
              </Text>
            ) : null}
            {sessionError ? (
              <Text size="sm" c="red" mt="xs" role="alert">
                {sessionError}
              </Text>
            ) : null}
            {transcript.error ? (
              <Text size="sm" c="red" mt="xs" role="alert">
                {transcript.error}
              </Text>
            ) : null}
          </div>
        )}
        {settingsOpen ? null : (
          <div className="action-dock">
            {view !== "live" ? (
              <Button
                variant="subtle"
                radius="xl"
                mb="xs"
                fullWidth
                onClick={() => setView("live")}
              >
                Back to live overlay
              </Button>
            ) : null}
            {view === "live" && startBlockedReason ? (
              <Text className="action-hint" id="start-blocked-reason">
                {startBlockedReason}
              </Text>
            ) : null}
            {active ? (
              <Text className="action-hint">
                Settings stay closed while a session is running. Stop capture to
                change keys.
              </Text>
            ) : null}
            <div className="ios-actions">
              <Button
                onClick={() => {
                  if (entitlementExhausted) {
                    return;
                  }
                  setMaterialsOpen(true);
                }}
                disabled={
                  entitlementExhausted ||
                  !consent ||
                  busy ||
                  capturing ||
                  paused ||
                  devices.length === 0
                }
                aria-describedby={
                  view === "live" && startBlockedReason
                    ? "start-blocked-reason"
                    : undefined
                }
              >
                Start
              </Button>
              <Button
                variant="light"
                onClick={() => {
                  void handlePauseOrResume();
                }}
                disabled={
                  busy ||
                  entitlementExhausted ||
                  (!capturing && !paused)
                }
                title={
                  !capturing && !paused
                    ? "Pause is available after capture starts."
                    : paused
                      ? "Resume capture"
                      : "Pause capture"
                }
              >
                {paused ? "Resume" : "Pause"}
              </Button>
              <Button
                color="red"
                onClick={() => {
                  void handleStop();
                }}
                disabled={busy || snapshot.status === "idle"}
                title={
                  snapshot.status === "idle"
                    ? "End session is available after capture starts."
                    : "End session, stop capture"
                }
                aria-label="End session, stop capture"
              >
                End session
              </Button>
            </div>
          </div>
        )}
        <StartMaterialsPrompt
          opened={materialsOpen && !entitlementExhausted}
          prep={prep}
          busy={busy}
          onPrepChange={updatePrep}
          onCancel={() => setMaterialsOpen(false)}
          onConfirm={async (selectedSourceIds) => {
            await handleStart(selectedSourceIds);
          }}
        />
        <EntitlementExhaustedModal
          opened={entitlementExhausted}
          entitlement={entitlement}
          plans={billingPlans}
          busy={billingBusy}
          error={billingError}
          onCheckout={(plan) => {
            void openCheckout(plan);
          }}
          onRefresh={() => {
            void refreshEntitlement();
          }}
          onCloseOverlay={() => {
            void handleClose();
          }}
        />
      </div>
    </div>
  );
}

function AnswerBody({
  text,
  style,
  streaming,
  empty,
  error,
}: {
  text: string;
  style: AnswerStyle;
  streaming: boolean;
  empty: string;
  error: boolean;
}) {
  if (!text.trim()) {
    return <p className={error ? "empty-line is-error" : "empty-line"}>{empty}</p>;
  }
  if (style === "full_response") {
    return (
      <p className="full-response" aria-busy={streaming}>
        {proseFromAnswer(text)}
      </p>
    );
  }
  const points = talkingPointsFromAnswer(text);
  if (points.length === 0) {
    return <p className={error ? "empty-line is-error" : "empty-line"}>{empty}</p>;
  }
  return (
    <ul className="talking-points" aria-busy={streaming}>
      {points.map((point, index) => (
        <li key={`${index}-${point}`}>{point}</li>
      ))}
    </ul>
  );
}

function formatClock(audioMs: number): string {
  const total = Math.max(0, Math.round(audioMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
