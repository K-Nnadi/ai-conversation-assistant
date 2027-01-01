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
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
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
  applySessionEvent,
  desktopCaptureLabel,
  emptyLiveState,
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
      } catch {
        // The socket can still deliver events if the HTTP catch-up fails.
      }
      if (!cancelled) {
        client.start();
      }
    })();

    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        void clientRef.current?.catchUp();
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
    setStyleError(null);
    try {
      await setSessionAnswerStyle(session.id, next);
      setAnswerStyle(next);
      await saveAnswerStyle(next);
    } catch (error) {
      setStyleError(
        error instanceof Error
          ? error.message
          : "The desktop session could not change the reply style.",
      );
    }
  }

  const answerText = live.answer.text || live.answer.draft;
  const displayStyle = live.answer.answerId ? live.answer.answerStyle : answerStyle;
  const points = talkingPointsFromAnswer(answerText);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack}>
        <Text style={{ color: colors.accent }}>Back</Text>
      </Pressable>
      <Text style={styles.title}>Live session</Text>
      <Text style={styles.subtitle}>{title}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Companion</Text>
        <Text style={styles.body}>
          Desktop connected. This phone is not listening and does not use the
          microphone.
        </Text>
        <Text style={styles.muted}>{desktopCaptureLabel(live.desktopStatus)}</Text>
        <Text style={styles.muted}>{connectionLabel(connection)}</Text>
      </View>
      <View style={styles.row}>
        <Pressable
          style={pane === "answers" ? styles.button : styles.secondaryButton}
          onPress={() => setPane("answers")}
        >
          <Text style={pane === "answers" ? styles.buttonText : styles.secondaryButtonText}>
            Answers
          </Text>
        </Pressable>
        <Pressable
          style={pane === "transcript" ? styles.button : styles.secondaryButton}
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
              {live.question?.text ?? "Waiting for a question from the desktop session."}
            </Text>
          </View>
          <View style={styles.card}>
            <Text style={[styles.label, { color: colors.accent }]}>Reply style</Text>
            <View style={styles.row}>
              {(["talking_points", "full_response"] as const).map((style) => (
                <Pressable
                  key={style}
                  style={answerStyle === style ? styles.button : styles.secondaryButton}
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
              New replies use this style. The phone asks the desktop session to
              change it.
            </Text>
            {styleError ? <Text style={styles.dangerText}>{styleError}</Text> : null}
          </View>
          <View style={styles.card}>
            <Text style={[styles.label, { color: colors.accent }]}>
              {answerCardTitle(displayStyle)}
            </Text>
            {!answerText ? (
              <Text style={styles.muted}>
                {displayStyle === "full_response"
                  ? "A full response appears here when the desktop session generates an answer."
                  : "Talking points appear here when the desktop session generates an answer."}
              </Text>
            ) : displayStyle === "full_response" ? (
              <Text style={styles.body}>{proseFromAnswer(answerText)}</Text>
            ) : (
              points.map((point, index) => (
                <Text key={`${index}-${point}`} style={styles.body}>
                  • {point}
                </Text>
              ))
            )}
            {live.answer.answerId && live.answer.answerStyle !== answerStyle ? (
              <Text style={styles.muted}>
                This answer was generated as {ANSWER_STYLE_LABELS[live.answer.answerStyle].toLowerCase()}.
                The next reply will use {ANSWER_STYLE_LABELS[answerStyle].toLowerCase()}.
              </Text>
            ) : null}
            {live.answer.sources.length > 0 ? (
              <Text style={styles.muted}>
                Sources: {uniqueAnswerSources(live.answer.sources).map((source) => source.title).join(", ")}
              </Text>
            ) : null}
            {live.answer.knowledgeMissing ? (
              <Text style={styles.muted}>
                Selected knowledge did not contain evidence for this answer.
              </Text>
            ) : null}
          </View>
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.label}>Transcript</Text>
          {live.lines.length === 0 && !live.partial ? (
            <Text style={styles.muted}>Waiting for desktop transcript events.</Text>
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

      {live.error ? <Text style={styles.dangerText}>{live.error}</Text> : null}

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

function connectionLabel(status: ConnectionState): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "connecting":
      return "Connecting";
    case "reconnecting":
      return "Reconnecting and catching up";
    case "unauthorized":
      return "Sign-in required";
    case "offline":
      return "Offline";
    default:
      return "Idle";
  }
}
