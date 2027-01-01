import { Button, Modal, Select, Text, TextInput } from "@mantine/core";
import {
  SESSION_MODE_LABELS,
  formatSessionWhen,
  historyPage,
  pairHistoryTurns,
  uniqueAnswerSources,
  type SessionMode,
} from "@conversation-assistant/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  deleteHistory,
  deleteHistoryRecording,
  exportHistory,
  getHistory,
  getHistoryRecording,
  listHistory,
  renameHistory,
  type HistoryDetail,
  type HistoryListItem,
} from "./api";

export function HistoryPanel() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<string | null>(null);
  const [sort, setSort] = useState<string | null>("date");
  const [recording, setRecording] = useState<string | null>(null);
  const [sessions, setSessions] = useState<HistoryListItem[]>([]);
  const [selected, setSelected] = useState<HistoryDetail | null>(null);
  const [rename, setRename] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const paged = historyPage(sessions, page);

  async function refresh() {
    const listed = await listHistory({
      q: query.trim() || undefined,
      mode: mode ?? undefined,
      sort: sort ?? undefined,
      recording: recording ?? undefined,
    });
    setSessions(listed.sessions);
    setSelected((current) =>
      current && listed.sessions.some((session) => session.id === current.id)
        ? current
        : null,
    );
  }

  useEffect(() => {
    setPage(0);
    setLoading(true);
    void refresh()
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [query, mode, sort, recording]);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  async function openSession(id: number) {
    setBusy(true);
    setError(null);
    setNotice(null);
    setConfirmDelete(false);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    try {
      const detail = await getHistory(id);
      setSelected(detail);
      setRename(detail.name);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setBusy(false);
    }
  }

  function seekTo(startedAtMs: number) {
    if (audioRef.current) {
      audioRef.current.currentTime = startedAtMs / 1000;
      void audioRef.current.play();
    }
  }

  function closeSession() {
    setSelected(null);
    setConfirmDelete(false);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
  }

  return (
    <div className="history-panel">
      <div className="ios-scroll">
      <Text className="footnote" mb="sm">
        Review saved sessions. A transcript-only session has no audio recording.
      </Text>
      <div className="ios-section">
        <div className="grouped history-filters">
          <div className="grouped-row history-filter-search">
            <TextInput
              label="Search"
              variant="unstyled"
              placeholder="Name, transcript, or question"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
          <div className="grouped-row">
            <Select
              label="Mode"
              variant="unstyled"
              clearable
              placeholder="All modes"
              data={[
                { value: "interview_practice", label: "Interview practice" },
                { value: "live_assistance", label: "Permitted live assistance" },
                { value: "technical_qa", label: "Technical Q&A" },
                { value: "meeting", label: "Meeting" },
                { value: "translation", label: "Translation" },
              ]}
              value={mode}
              onChange={setMode}
            />
          </div>
          <div className="grouped-row">
            <Select
              label="Sort"
              variant="unstyled"
              data={[
                { value: "date", label: "Date" },
                { value: "duration", label: "Duration" },
              ]}
              value={sort}
              onChange={setSort}
            />
          </div>
          <div className="grouped-row">
            <Select
              label="Recording"
              variant="unstyled"
              clearable
              placeholder="All sessions"
              data={[
                { value: "recorded", label: "Has recording" },
                { value: "transcript_only", label: "Transcript only" },
              ]}
              value={recording}
              onChange={setRecording}
            />
          </div>
        </div>
      </div>

      <div className="ios-section">
        <div className="section-label">Sessions</div>
        <div className="grouped">
          {loading ? (
            <div className="grouped-row">
              <Text size="sm" c="dimmed" role="status">
                Loading saved sessions…
              </Text>
            </div>
          ) : sessions.length === 0 ? (
            <div className="grouped-row">
              <Text size="sm" c="dimmed">
                {error
                  ? "Saved sessions could not be loaded."
                  : query.trim() || mode || recording
                    ? "No sessions match these filters."
                    : "No saved sessions yet."}
              </Text>
            </div>
          ) : (
            paged.items.map((session) => {
              const when = formatSessionWhen(session.endedAt, session.startedAt);
              return (
                <button
                  type="button"
                  className={`history-row${selected?.id === session.id ? " is-selected" : ""}`}
                  key={session.id}
                  aria-haspopup="dialog"
                  aria-current={selected?.id === session.id ? "true" : undefined}
                  onClick={() => {
                    void openSession(session.id);
                  }}
                >
                  <Text size="sm">{session.name || "Untitled session"}</Text>
                  <Text size="xs" c="dimmed">
                    {modeLabel(session.mode)}
                    {when ? ` · ${when}` : ""}
                    {session.hasRecording ? " · recording" : " · transcript only"}
                  </Text>
                </button>
              );
            })
          )}
        </div>
      </div>

      {!selected && notice ? (
        <Text size="sm" c="teal" mt="sm" role="status">
          {notice}
        </Text>
      ) : null}
      {!selected && error ? (
        <Text size="sm" c="red" mt="sm" role="alert">
          {error}
        </Text>
      ) : null}
      </div>

      {!loading && paged.pageCount > 1 ? (
        <div className="history-pager">
          <Button
            variant="light"
            radius="xl"
            disabled={paged.page === 0}
            onClick={() => setPage(paged.page - 1)}
          >
            Previous
          </Button>
          <Text size="xs" c="dimmed">
            {paged.start}–{paged.end} of {sessions.length}
          </Text>
          <Button
            variant="light"
            radius="xl"
            disabled={paged.page >= paged.pageCount - 1}
            onClick={() => setPage(paged.page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}

      <Modal
        opened={selected !== null}
        onClose={closeSession}
        title={selected?.name || "Untitled session"}
        centered
        radius="lg"
        size="70%"
        padding="md"
        overlayProps={{ backgroundOpacity: 0.55, blur: 8 }}
        closeButtonProps={{ "aria-label": "Close session" }}
        classNames={{
          content: "history-modal-content",
          header: "history-modal-header",
          body: "history-modal-body",
          title: "history-modal-title",
        }}
      >
        {selected ? (
          <div className="grouped">
            <div className="grouped-row">
              <TextInput
                label="Name"
                variant="unstyled"
                value={rename}
                onChange={(event) => setRename(event.currentTarget.value)}
              />
              <Button
                mt="xs"
                radius="xl"
                disabled={busy}
                onClick={() => {
                  void (async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const next = await renameHistory(selected.id, rename);
                      setSelected(next);
                      await refresh();
                      setNotice("Session renamed.");
                    } catch (renameError) {
                      setError(
                        renameError instanceof Error
                          ? renameError.message
                          : String(renameError),
                      );
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                Rename
              </Button>
            </div>
            <div className="grouped-row">
              <Text size="sm">
                {formatSessionWhen(selected.endedAt, selected.startedAt) || "No date"} ·{" "}
                {formatDuration(selected.durationMs)} · {selected.lifecycle} ·{" "}
                {modeLabel(selected.mode)}
              </Text>
              <Text size="xs" c="dimmed">
                {selected.sourceLanguage} / {selected.readingLanguage} /{" "}
                {selected.answerLanguage}
                {selected.description ? ` · ${selected.description}` : ""}
              </Text>
            </div>
            <Section title="Transcript" empty="No transcript was saved.">
              {selected.transcript.map((line) => (
                <button
                  type="button"
                  key={line.segmentId}
                  className="history-row"
                  onClick={() => seekTo(line.startedAtMs)}
                >
                  <Text size="sm" className="transcript-bubble">
                    {formatMs(line.startedAtMs)} · {line.text}
                  </Text>
                </button>
              ))}
            </Section>
            <Section title="Translations" empty="No translations were saved.">
              {selected.translations.map((item, index) => (
                <Text key={`${item.segmentId ?? "t"}-${index}`} size="sm">
                  {item.text}
                </Text>
              ))}
            </Section>
            <Section
              title="Conversation"
              empty="No questions or answers were saved."
            >
              {pairHistoryTurns(selected.questions, selected.answers).map(
                (turn, index) => (
                  <div
                    key={turn.question?.questionId ?? turn.answers[0]?.answerId ?? index}
                    className="history-chat"
                  >
                    <div className="history-chat-row incoming">
                      <Text size="sm" className="history-chat-bubble incoming">
                        {turn.question?.text ??
                          "No question was saved for this answer."}
                      </Text>
                    </div>
                    {turn.answers.length === 0 ? (
                      <Text size="xs" c="dimmed" className="history-chat-note">
                        No answer was saved.
                      </Text>
                    ) : (
                      turn.answers.map((answer) => (
                        <div key={answer.answerId} className="history-chat-row outgoing">
                          <Text size="sm" className="history-chat-bubble outgoing">
                            {answer.text}
                          </Text>
                          {answer.sources.length > 0 ? (
                            uniqueAnswerSources(answer.sources).map((source) => (
                              <Text
                                key={`${answer.answerId}-${source.sourceId}`}
                                size="xs"
                                c="dimmed"
                              >
                                Source: {source.title}
                                {source.url ? ` · ${source.url}` : ""}
                              </Text>
                            ))
                          ) : answer.knowledgeMissing ? (
                            <Text size="xs" c="dimmed">
                              Selected knowledge did not contain evidence for this answer.
                            </Text>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                ),
              )}
            </Section>
            <Section title="Attached sources" empty="No sources were attached.">
              {selected.sources.map((source) => (
                <Text key={source.id} size="sm">
                  {source.title} · v{source.version}
                  {source.sourceUrl ? ` · ${source.sourceUrl}` : ""}
                  {source.fetchedAt ? ` · fetched ${source.fetchedAt}` : ""}
                </Text>
              ))}
            </Section>
            <Section
              title="Summary"
              empty={
                selected.summaryError ||
                "No summary is available for this session."
              }
            >
              {selected.summary ? <Text size="sm">{selected.summary}</Text> : null}
            </Section>
            <Section title="Feedback" empty="No feedback was saved.">
              {selected.feedback ? <Text size="sm">{selected.feedback}</Text> : null}
            </Section>
            <Section
              title="Unanswered questions"
              empty="No unanswered questions were saved."
            >
              {selected.unansweredQuestions.map((question) => (
                <Text key={question} size="sm">
                  {question}
                </Text>
              ))}
            </Section>
            <Section title="Follow-ups" empty="No follow-up actions were saved.">
              {selected.followUps.map((item) => (
                <Text key={item} size="sm">
                  {item}
                </Text>
              ))}
            </Section>
            <div className="grouped-row">
              <Text size="sm" mb={6}>
                Recording
              </Text>
              {selected.hasRecording ? (
                <>
                  <Button
                    radius="xl"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setError(null);
                        try {
                          const blob = await getHistoryRecording(selected.id);
                          if (audioUrl) {
                            URL.revokeObjectURL(audioUrl);
                          }
                          setAudioUrl(URL.createObjectURL(blob));
                        } catch (recordingError) {
                          setError(
                            recordingError instanceof Error
                              ? recordingError.message
                              : "No recording is available for this session.",
                          );
                        }
                      })();
                    }}
                  >
                    Load recording
                  </Button>
                  {audioUrl ? (
                    <audio
                      ref={audioRef}
                      controls
                      src={audioUrl}
                      aria-label="Session recording"
                    />
                  ) : null}
                  <Button
                    mt="xs"
                    radius="xl"
                    color="red"
                    variant="light"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setError(null);
                        try {
                          await deleteHistoryRecording(selected.id);
                          const next = await getHistory(selected.id);
                          setSelected(next);
                          if (audioUrl) {
                            URL.revokeObjectURL(audioUrl);
                            setAudioUrl(null);
                          }
                          setNotice("Recording deleted. The transcript was kept.");
                        } catch (recordingError) {
                          setError(
                            recordingError instanceof Error
                              ? recordingError.message
                              : "The recording could not be deleted.",
                          );
                        }
                      })();
                    }}
                  >
                    Delete recording
                  </Button>
                </>
              ) : (
                <Text size="sm" c="dimmed">
                  {selected.recordAudio
                    ? "No recording is available for this session."
                    : "Recording was not enabled, so no audio was retained."}
                </Text>
              )}
            </div>
            <div className="grouped-row">
              <Button
                radius="xl"
                disabled={busy}
                onClick={() => {
                  void (async () => {
                    setError(null);
                    try {
                      const exported = await exportHistory(selected.id);
                      const blob = new Blob([JSON.stringify(exported, null, 2)], {
                        type: "application/json",
                      });
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = `${exported.name || "session"}.json`;
                      link.click();
                      URL.revokeObjectURL(url);
                      setNotice("Session exported.");
                    } catch (exportError) {
                      setError(
                        exportError instanceof Error
                          ? exportError.message
                          : String(exportError),
                      );
                    }
                  })();
                }}
              >
                Export
              </Button>
            </div>
            <div className="grouped-row">
              {confirmDelete ? (
                <>
                  <Text size="sm" mb="xs">
                    Delete this session permanently?
                  </Text>
                  <Button
                    color="red"
                    radius="xl"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          await deleteHistory(selected.id);
                          closeSession();
                          await refresh();
                          setNotice("Session deleted.");
                        } catch {
                          setError("The session could not be deleted.");
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Confirm delete
                  </Button>
                  <Button
                    mt="xs"
                    variant="subtle"
                    radius="xl"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  color="red"
                  variant="light"
                  radius="xl"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </Button>
              )}
            </div>
            {notice ? (
              <div className="grouped-row">
                <Text size="sm" c="teal" role="status">
                  {notice}
                </Text>
              </div>
            ) : null}
            {error ? (
              <div className="grouped-row">
                <Text size="sm" c="red" role="alert">
                  {error}
                </Text>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode;
}) {
  const items = Array.isArray(children)
    ? children.filter(Boolean)
    : children
      ? [children]
      : [];
  return (
    <div className="grouped-row">
      <Text size="sm" mb={6}>
        {title}
      </Text>
      {items.length === 0 ? (
        <Text size="sm" c="dimmed">
          {empty}
        </Text>
      ) : (
        children
      )}
    </div>
  );
}

function formatDuration(durationMs: number | null): string {
  if (!durationMs) {
    return "0s";
  }
  const seconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function formatMs(startedAtMs: number): string {
  const seconds = Math.floor(startedAtMs / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function modeLabel(mode: string): string {
  return SESSION_MODE_LABELS[mode as SessionMode] ?? mode;
}
