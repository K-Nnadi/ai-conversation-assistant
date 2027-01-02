import {
  SESSION_MODE_LABELS,
  formatSessionWhen,
  historyPage,
  pairHistoryTurns,
  uniqueAnswerSources,
  type SessionMode,
} from "@conversation-assistant/shared";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { describeApiFailure } from "../api-errors";
import {
  deleteHistory,
  getHistory,
  listHistory,
  renameHistory,
  type HistoryDetail,
  type HistoryListItem,
} from "../api";
import { colors, styles } from "../theme";

interface HistoryScreenProps {
  initialSessionId?: number;
  onBack: () => void;
}

export function HistoryScreen({ initialSessionId, onBack }: HistoryScreenProps) {
  const [query, setQuery] = useState("");
  const [sessions, setSessions] = useState<HistoryListItem[]>([]);
  const [selected, setSelected] = useState<HistoryDetail | null>(null);
  const [rename, setRename] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const paged = historyPage(sessions, page);

  async function refresh() {
    const listed = await listHistory({
      q: query.trim() || undefined,
      sort: "date",
    });
    setSessions(listed.sessions);
    setError(null);
  }

  async function openSession(id: number) {
    const detail = await getHistory(id);
    setSelected(detail);
    setRename(detail.name);
  }

  useEffect(() => {
    setPage(0);
    setLoading(true);
    void refresh()
      .catch((loadError: unknown) => {
        setError(describeApiFailure(loadError));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [query]);

  useEffect(() => {
    if (!initialSessionId) {
      return;
    }
    void openSession(initialSessionId).catch((loadError: unknown) => {
      setError(describeApiFailure(loadError));
    });
  }, [initialSessionId]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack}>
        <Text style={{ color: colors.accent }}>Back</Text>
      </Pressable>
      <Text style={styles.title}>History</Text>
      <Text style={styles.subtitle}>
        Review saved transcripts, questions, answers, translations, and sources.
      </Text>
      <TextInput
        style={styles.input}
        value={query}
        placeholder="Search name, transcript, or question"
        placeholderTextColor={colors.muted}
        onChangeText={setQuery}
      />
      {!selected && error ? (
        <View style={styles.banner}>
          <Text style={styles.dangerText}>{error}</Text>
          <Pressable
            style={styles.secondaryButton}
            onPress={() => {
              setLoading(true);
              void refresh()
                .catch((loadError: unknown) => {
                  setError(describeApiFailure(loadError));
                })
                .finally(() => {
                  setLoading(false);
                });
            }}
          >
            <Text style={styles.secondaryButtonText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {!selected && notice ? <Text style={styles.muted}>{notice}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.label}>Saved sessions</Text>
        {loading ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>Loading saved sessions…</Text>
          </View>
        ) : error && sessions.length === 0 ? (
          <Text style={styles.muted}>
            History cannot be listed until the local API is reachable.
          </Text>
        ) : sessions.length === 0 ? (
          <Text style={styles.muted}>
            {query.trim() ? "No sessions match these filters." : "No saved sessions yet."}
          </Text>
        ) : (
          <>
            {paged.items.map((session) => {
              const when = formatSessionWhen(session.endedAt, session.startedAt);
              return (
                <Pressable
                  key={session.id}
                  style={styles.secondaryButton}
                  onPress={() => {
                    void openSession(session.id).catch((loadError: unknown) => {
                      setError(describeApiFailure(loadError));
                    });
                  }}
                >
                  <Text style={styles.secondaryButtonText}>
                    {session.name || "Untitled session"} ·{" "}
                    {SESSION_MODE_LABELS[session.mode as SessionMode] ?? session.mode}
                    {when ? ` · ${when}` : ""}
                  </Text>
                </Pressable>
              );
            })}
            {paged.pageCount > 1 ? (
              <View style={styles.row}>
                <Pressable
                  style={styles.secondaryButton}
                  disabled={paged.page === 0}
                  onPress={() => setPage(paged.page - 1)}
                >
                  <Text style={styles.secondaryButtonText}>Previous</Text>
                </Pressable>
                <Text style={styles.muted}>
                  {paged.start}–{paged.end} of {sessions.length}
                </Text>
                <Pressable
                  style={styles.secondaryButton}
                  disabled={paged.page >= paged.pageCount - 1}
                  onPress={() => setPage(paged.page + 1)}
                >
                  <Text style={styles.secondaryButtonText}>Next</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </View>

      <Modal
        visible={selected !== null}
        animationType="slide"
        onRequestClose={() => setSelected(null)}
      >
        {selected ? (
          <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <Pressable onPress={() => setSelected(null)}>
              <Text style={{ color: colors.accent }}>Close</Text>
            </Pressable>
            <Text style={styles.title}>{selected.name || "Untitled session"}</Text>
            {error ? <Text style={styles.dangerText}>{error}</Text> : null}
            {notice ? <Text style={styles.muted}>{notice}</Text> : null}
            <View style={styles.card}>
          <Text style={styles.label}>Review</Text>
          <TextInput style={styles.input} value={rename} onChangeText={setRename} />
          <Pressable
            style={styles.secondaryButton}
            onPress={() => {
              void renameHistory(selected.id, rename)
                .then(async (next) => {
                  setSelected(next);
                  await refresh();
                  setNotice("Session renamed.");
                })
                .catch((renameError: unknown) => {
                  setError(describeApiFailure(renameError));
                });
            }}
          >
            <Text style={styles.secondaryButtonText}>Rename</Text>
          </Pressable>
          <Text style={styles.muted}>
            {formatSessionWhen(selected.endedAt, selected.startedAt) || "No date"} ·{" "}
            {selected.lifecycle} ·{" "}
            {selected.hasRecording ? "recording available" : "transcript only"}
          </Text>

          <Text style={styles.label}>Transcript</Text>
          {selected.transcript.length === 0 ? (
            <Text style={styles.muted}>No transcript was saved.</Text>
          ) : (
            selected.transcript.map((line) => (
              <Text key={line.segmentId} style={styles.body}>
                {line.text}
              </Text>
            ))
          )}

          <Text style={styles.label}>Translations</Text>
          {selected.translations.length === 0 ? (
            <Text style={styles.muted}>No translations were saved.</Text>
          ) : (
            selected.translations.map((item, index) => (
              <Text key={`${item.segmentId ?? "t"}-${index}`} style={styles.body}>
                {item.text}
              </Text>
            ))
          )}

          <Text style={styles.label}>Conversation</Text>
          {selected.questions.length === 0 && selected.answers.length === 0 ? (
            <Text style={styles.muted}>No questions or answers were saved.</Text>
          ) : (
            pairHistoryTurns(selected.questions, selected.answers).map(
              (turn, index) => (
                <View
                  key={
                    turn.question?.questionId ??
                    turn.answers[0]?.answerId ??
                    String(index)
                  }
                  style={styles.chatTurn}
                >
                  <View style={[styles.chatRow, styles.chatIncoming]}>
                    <Text style={[styles.chatBubble, styles.chatIncomingBubble]}>
                      {turn.question?.text ??
                        "No question was saved for this answer."}
                    </Text>
                  </View>
                  {turn.answers.length === 0 ? (
                    <Text style={[styles.muted, styles.chatNote]}>
                      No answer was saved.
                    </Text>
                  ) : (
                    turn.answers.map((answer) => (
                      <View
                        key={answer.answerId}
                        style={[styles.chatRow, styles.chatOutgoing]}
                      >
                        <Text style={[styles.chatBubble, styles.chatOutgoingBubble]}>
                          {answer.text}
                        </Text>
                        {uniqueAnswerSources(answer.sources).map((source) => (
                          <Text
                            key={`${answer.answerId}-${source.sourceId}`}
                            style={styles.muted}
                          >
                            Source: {source.title}
                          </Text>
                        ))}
                      </View>
                    ))
                  )}
                </View>
              ),
            )
          )}

          <Text style={styles.label}>Attached sources</Text>
          {selected.sources.length === 0 ? (
            <Text style={styles.muted}>No sources were attached.</Text>
          ) : (
            selected.sources.map((source) => (
              <Text key={source.id} style={styles.body}>
                {source.title}
              </Text>
            ))
          )}

          {selected.summary ? (
            <>
              <Text style={styles.label}>Summary</Text>
              <Text style={styles.body}>{selected.summary}</Text>
            </>
          ) : null}

          <Pressable
            style={styles.secondaryButton}
            onPress={() => {
              void deleteHistory(selected.id)
                .then(async () => {
                  setSelected(null);
                  await refresh();
                  setNotice("Session deleted.");
                })
                .catch((deleteError: unknown) => {
                  setError(describeApiFailure(deleteError));
                });
            }}
          >
            <Text style={styles.secondaryButtonText}>Delete session</Text>
          </Pressable>
            </View>
          </ScrollView>
        ) : null}
      </Modal>
    </ScrollView>
  );
}
