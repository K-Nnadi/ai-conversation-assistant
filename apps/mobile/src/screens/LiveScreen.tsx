import {
  ANSWER_STYLE_LABELS,
  answerCardTitle,
  parseAnswerStyle,
  proseFromAnswer,
  talkingPointsFromAnswer,
  uniqueAnswerSources,
  type AnswerStyle,
} from "@conversation-assistant/shared";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { describeApiFailure } from "../api-errors";
import {
  getSession,
  replayEvents,
  setSessionAnswerStyle,
  TOKEN_KEY,
  type SessionSummary,
} from "../api";
import { loadAnswerStyle, saveAnswerStyle } from "../answer-style";
import {
  CompanionClient,
  type ConnectionState,
} from "../companion-client";
import {
  connectionLabel,
  emptyQuestionCopy,
  emptyTranscriptCopy,
  liveDesktopStatusLabel,
  PHONE_NOT_LISTENING,
} from "../companion-copy";
import {
  applySessionEvent,
  emptyLiveState,
  transcriptAnswerForQuestion,
  showAnswerStyle,
  type LiveViewState,
} from "../live-state";
import { readJson, readSecret, writeJson } from "../storage";
import { colors, styles } from "../theme";

interface LiveScreenProps {
  session: SessionSummary;
  onBack: () => void;
  onReviewHistory: (sessionId: number) => void;
}

export function LiveScreen({ session, onBack, onReviewHistory }: LiveScreenProps) {
  const [live, setLive] = useState<LiveViewState>(emptyLiveState);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [title, setTitle] = useState(session.config.name || "Live session");
  const [pane, setPane] = useState<"answers" | "transcript">("answers");
  const [answerStyle, setAnswerStyle] = useState<AnswerStyle>(
    parseAnswerStyle(session.config.answerStyle),
  );
  const [styleError, setStyleError] = useState<string | null>(null);
  const [followError, setFollowError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const clientRef = useRef<CompanionClient | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cursorKey = `conversation-assistant.cursor.${session.id}`;

    void (async () => {
      const storedStyle = await loadAnswerStyle();
      if (!cancelled && !session.config.answerStyle) {
        setAnswerStyle(storedStyle);
      }
      const token = await readSecret(TOKEN_KEY);
      if (!token || cancelled) {
        setConnection("unauthorized");
        setBooting(false);
        return;
      }
      const stored = await readJson<{ sequence: number }>(cursorKey);
      const client = new CompanionClient({
        token,
        sessionId: session.id,
        lastSequence: stored?.sequence ?? 0,
        fetchMissedEvents: async (afterSequence) => {
          const replay = await replayEvents(session.id, afterSequence);
          return replay.events;
        },
        persistCursor: (sequence) => {
          void writeJson(cursorKey, { sequence });
        },
        onEvent: (event) => {
          setLive((current) => applySessionEvent(current, event));
        },
        onStatus: setConnection,
      });
      clientRef.current = client;
      try {
        await client.catchUp();
        const latest = await getSession(session.id);
        if (!cancelled) {
          setTitle(latest.config.name || title);
          setAnswerStyle(parseAnswerStyle(latest.config.answerStyle));
          setFollowError(null);
          setLive((current) => ({
            ...current,
            desktopStatus:
              latest.status === "capturing" ||
              latest.status === "paused" ||
              latest.status === "ended"
                ? latest.status
                : current.desktopStatus,
          }));
        }
      } catch (error) {
        if (!cancelled) {
          setFollowError(describeApiFailure(error));
        }
      }
      if (!cancelled) {
        client.start();
        setBooting(false);
      }
    })();

    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        void clientRef.current?.catchUp().catch((error: unknown) => {
          setFollowError(describeApiFailure(error));
        });
      }
    });

    return () => {
      cancelled = true;
      appState.remove();
      clientRef.current?.stop();
      clientRef.current = null;
    };
  }, [session.id]);

  async function handleAnswerStyle(next: AnswerStyle) {
    if (next === answerStyle) {
      return;
    }
    setStyleError(null);
    const liveAnswer =
      live.desktopStatus === "capturing" &&
      Boolean(live.question) &&
      Boolean(live.answer.answerId || live.answer.text);
    if (liveAnswer) {
      setLive((current) => showAnswerStyle(current, next));
    }
    try {
      await setSessionAnswerStyle(session.id, next);
      setAnswerStyle(next);
      await saveAnswerStyle(next);
    } catch (error) {
      setStyleError(
        describeApiFailure(
          error,
          "The desktop session could not change the reply style.",
        ),
      );
    }
  }

  const answerText = live.answer.text || live.answer.draft;
  const displayStyle = live.answer.answerId ? live.answer.answerStyle : answerStyle;
  const connected = connection === "connected";

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack}>
        <Text style={{ color: colors.accent }}>Back</Text>
      </Pressable>
      <Text style={styles.title}>Live session</Text>
      <Text style={styles.subtitle}>{title}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Companion</Text>
        <Text style={styles.body}>{PHONE_NOT_LISTENING}</Text>
        {booting || connection === "connecting" ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>{connectionLabel(connection)}</Text>
          </View>
        ) : (
          <Text style={connected ? styles.muted : styles.dangerText}>
            {connectionLabel(connection)}
          </Text>
        )}
        <Text style={styles.muted}>
          {liveDesktopStatusLabel(connection, live.desktopStatus)}
        </Text>
        {live.usageAudioMs > 0 ? (
          <Text style={styles.muted}>
            Desktop audio metered {formatClock(live.usageAudioMs)}
          </Text>
        ) : null}
      </View>
      {followError ? (
        <View style={styles.banner}>
          <Text style={styles.dangerText}>{followError}</Text>
        </View>
      ) : null}
      <View style={styles.tabRow}>
        <Pressable
          style={[styles.tab, pane === "answers" ? styles.tabActive : null]}
          onPress={() => setPane("answers")}
        >
          <Text style={pane === "answers" ? styles.buttonText : styles.secondaryButtonText}>
            Answers
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, pane === "transcript" ? styles.tabActive : null]}
          onPress={() => setPane("transcript")}
        >
          <Text
            style={pane === "transcript" ? styles.buttonText : styles.secondaryButtonText}
          >
            Transcript
          </Text>
        </Pressable>
      </View>

      {pane === "answers" ? (
        <>
          <View style={styles.card}>
            <Text style={[styles.label, { color: colors.accent }]}>Detected question</Text>
            <Text style={[styles.body, { fontSize: 22, lineHeight: 28 }]}>
              {live.question?.text ?? emptyQuestionCopy(connection)}
            </Text>
          </View>
          <View style={styles.card}>
            <Text style={[styles.label, { color: colors.accent }]}>Reply style</Text>
            <View style={styles.tabRow}>
              {(["talking_points", "full_response"] as const).map((style) => (
                <Pressable
                  key={style}
                  style={[styles.tab, answerStyle === style ? styles.tabActive : null]}
                  onPress={() => {
                    void handleAnswerStyle(style);
                  }}
                >
                  <Text
                    style={
                      answerStyle === style
                        ? styles.buttonText
                        : styles.secondaryButtonText
                    }
                  >
                    {ANSWER_STYLE_LABELS[style]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.muted}>
              Switching style asks the desktop session to generate the other
              version for the current question. Both styles are detailed enough
              to speak. Talking points stay in bullets. A full response is
              written prose. The phone is not listening.
            </Text>
            {styleError ? <Text style={styles.dangerText}>{styleError}</Text> : null}
          </View>
          <View style={styles.card}>
            <Text style={[styles.label, { color: colors.accent }]}>
              {answerCardTitle(displayStyle)}
            </Text>
            <AnswerBody
              text={answerText}
              style={displayStyle}
              streaming={live.answer.streaming}
              empty={
                displayStyle === "full_response"
                  ? "A full response appears here when the desktop session generates an answer."
                  : "Talking points appear here when the desktop session generates an answer."
              }
              error={false}
            />
            {!live.answer.streaming && live.answer.sources.length > 0 ? (
              <View style={styles.sourceRow}>
                <Text style={styles.label}>Sources</Text>
                {uniqueAnswerSources(live.answer.sources).map((source) => (
                  <Text key={source.sourceId} style={styles.sourceChip}>
                    {source.title}
                  </Text>
                ))}
              </View>
            ) : null}
            {!live.answer.streaming && live.answer.knowledgeMissing ? (
              <Text style={styles.muted}>
                Selected knowledge did not contain evidence for this answer.
              </Text>
            ) : null}
          </View>
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.label}>Transcript</Text>
          {live.lines.length === 0 && !live.partial && live.questions.length === 0 ? (
            <Text style={styles.muted}>
              {emptyTranscriptCopy(connection, live.desktopStatus)}
            </Text>
          ) : (
            <>
              {live.lines.map((line) => (
                <Text key={line.segmentId} style={styles.body}>
                  {line.text}
                </Text>
              ))}
              {live.partial ? (
                <Text style={styles.muted}>{live.partial.text}</Text>
              ) : null}
              {live.questions.map((question) => {
                const answer = transcriptAnswerForQuestion(
                  question.questionId,
                  live.answers,
                  live.question?.questionId ?? null,
                  live.answer.answerStyle,
                );
                return (
                  <View key={question.questionId} style={styles.chatTurn}>
                    <View style={[styles.chatRow, styles.chatIncoming]}>
                      <Text style={[styles.chatBubble, styles.chatIncomingBubble]}>
                        {question.text}
                      </Text>
                    </View>
                    {answer ? (
                      <View style={[styles.chatRow, styles.chatOutgoing]}>
                        <View style={[styles.chatBubble, styles.chatOutgoingBubble]}>
                          <AnswerBody
                            text={answer.text}
                            style={answer.answerStyle}
                            streaming={answer.streaming}
                            empty=""
                            error={false}
                          />
                        </View>
                      </View>
                    ) : (
                      <Text style={[styles.muted, styles.chatNote]}>No answer yet.</Text>
                    )}
                  </View>
                );
              })}
            </>
          )}
        </View>
      )}

      {live.translations.length > 0 || live.translationPartial ? (
        <View style={styles.card}>
          <Text style={styles.label}>Translation</Text>
          {live.translations.map((line) => (
            <Text key={line.segmentId} style={styles.body}>
              {line.text}
            </Text>
          ))}
          {live.translationPartial ? (
            <Text style={styles.muted}>{live.translationPartial.text}</Text>
          ) : null}
        </View>
      ) : null}

      {live.error ? (
        <View style={styles.banner}>
          <Text style={styles.dangerText}>{live.error}</Text>
        </View>
      ) : null}

      {live.desktopStatus === "ended" ? (
        <Pressable
          style={styles.button}
          onPress={() => onReviewHistory(session.id)}
        >
          <Text style={styles.buttonText}>Review saved session</Text>
        </Pressable>
      ) : null}
    </ScrollView>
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
    return (
      <Text style={error ? styles.dangerText : styles.muted}>
        {streaming ? "The desktop session is generating an answer…" : empty}
      </Text>
    );
  }
  if (style === "full_response") {
    return <Text style={styles.body}>{proseFromAnswer(text)}</Text>;
  }
  const points = talkingPointsFromAnswer(text);
  if (points.length === 0) {
    return <Text style={styles.muted}>{empty}</Text>;
  }
  return (
    <View style={{ gap: 8 }}>
      {points.map((point, index) => (
        <View key={`${index}-${point}`} style={styles.pointRow}>
          <View style={styles.pointDot} />
          <Text style={[styles.body, { flex: 1 }]}>{point}</Text>
        </View>
      ))}
      {streaming ? (
        <Text style={styles.muted}>The desktop session is still generating…</Text>
      ) : null}
    </View>
  );
}

function formatClock(audioMs: number): string {
  const total = Math.max(0, Math.round(audioMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
