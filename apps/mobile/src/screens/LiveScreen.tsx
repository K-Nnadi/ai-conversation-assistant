import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import { getSession, replayEvents, TOKEN_KEY, type SessionSummary } from "../api";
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
  const clientRef = useRef<CompanionClient | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cursorKey = `conversation-assistant.cursor.${session.id}`;

    void (async () => {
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

  const answerText = live.answer.text || live.answer.draft;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack}>
        <Text style={{ color: colors.accent }}>Back</Text>
      </Pressable>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Companion mode</Text>
        <Text style={styles.body}>
          This phone is not listening. It is receiving updates from the desktop
          session and does not use the microphone.
        </Text>
        <Text style={styles.muted}>{desktopCaptureLabel(live.desktopStatus)}</Text>
        <Text style={styles.muted}>Connection: {connectionLabel(connection)}</Text>
      </View>

      {live.question ? (
        <View style={styles.card}>
          <Text style={styles.label}>Latest question</Text>
          <Text style={styles.body}>{live.question.text}</Text>
        </View>
      ) : null}

      {answerText ? (
        <View style={styles.card}>
          <Text style={styles.label}>
            Suggested answer{live.answer.streaming ? " · streaming" : ""}
          </Text>
          <Text style={styles.body}>{answerText}</Text>
          {live.answer.sources.map((source) => (
            <Text key={source.sourceId} style={styles.muted}>
              Source: {source.title}
            </Text>
          ))}
          {live.answer.knowledgeMissing ? (
            <Text style={styles.muted}>
              Selected knowledge did not contain evidence for this answer.
            </Text>
          ) : null}
        </View>
      ) : null}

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
