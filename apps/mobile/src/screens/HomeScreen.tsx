import { SESSION_MODE_LABELS, type SessionMode } from "@conversation-assistant/shared";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { describeApiFailure } from "../api-errors";
import {
  listDrafts,
  listLiveSessions,
  type AuthUser,
  type SessionSummary,
} from "../api";
import { PHONE_NOT_LISTENING } from "../companion-copy";
import { colors, styles } from "../theme";

interface HomeScreenProps {
  user: AuthUser;
  onFollow: (session: SessionSummary) => void;
  onPrepare: (draftId?: number) => void;
  onHistory: () => void;
  onSignOut: () => void;
}

export function HomeScreen({
  user,
  onFollow,
  onPrepare,
  onHistory,
  onSignOut,
}: HomeScreenProps) {
  const [live, setLive] = useState<SessionSummary[]>([]);
  const [drafts, setDrafts] = useState<SessionSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [liveResult, draftResult] = await Promise.all([
        listLiveSessions(),
        listDrafts(),
      ]);
      setLive(liveResult.sessions);
      setDrafts(draftResult.sessions);
      setError(null);
    } catch (loadError) {
      setError(describeApiFailure(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 2500);
    return () => clearInterval(timer);
  }, [refresh]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Companion</Text>
      <Text style={styles.subtitle}>
        Signed in as {user.displayName} ({user.id}). {PHONE_NOT_LISTENING}
      </Text>
      {error ? (
        <View style={styles.banner}>
          <Text style={styles.dangerText}>{error}</Text>
          <Pressable
            style={styles.secondaryButton}
            onPress={() => {
              setLoading(true);
              void refresh();
            }}
          >
            <Text style={styles.secondaryButtonText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.label}>Active desktop sessions</Text>
        {loading ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>Looking for a live desktop session…</Text>
          </View>
        ) : error && live.length === 0 ? (
          <Text style={styles.muted}>
            Active sessions cannot be listed until the local API is reachable.
          </Text>
        ) : live.length === 0 ? (
          <Text style={styles.muted}>
            No active session for this account. Start capture on the desktop,
            then return here. This phone is not listening.
          </Text>
        ) : (
          live.map((session) => (
            <Pressable
              key={session.id}
              style={styles.secondaryButton}
              onPress={() => onFollow(session)}
            >
              <Text style={styles.secondaryButtonText}>
                Follow {session.config.name || "untitled session"} ·{" "}
                {liveStatusLabel(session)}
              </Text>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Saved drafts</Text>
        {loading ? (
          <Text style={styles.muted}>Loading drafts…</Text>
        ) : error && drafts.length === 0 ? (
          <Text style={styles.muted}>
            Drafts cannot be listed until the local API is reachable.
          </Text>
        ) : drafts.length === 0 ? (
          <Text style={styles.muted}>No drafts yet.</Text>
        ) : (
          drafts.map((session) => (
            <Pressable
              key={session.id}
              style={styles.secondaryButton}
              onPress={() => onPrepare(session.id)}
            >
              <Text style={styles.secondaryButtonText}>
                {session.config.name || "Untitled draft"} ·{" "}
                {modeLabel(session.config.mode)}
              </Text>
            </Pressable>
          ))
        )}
        <Pressable style={styles.button} onPress={() => onPrepare()}>
          <Text style={styles.buttonText}>Prepare a named session</Text>
        </Pressable>
      </View>

      <Pressable style={styles.secondaryButton} onPress={onHistory}>
        <Text style={styles.secondaryButtonText}>Review session history</Text>
      </Pressable>
      <Pressable style={styles.secondaryButton} onPress={onSignOut}>
        <Text style={styles.secondaryButtonText}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function modeLabel(mode: string): string {
  return SESSION_MODE_LABELS[mode as SessionMode] ?? mode;
}

function liveStatusLabel(session: SessionSummary): string {
  if (session.status === "paused" || session.lifecycle === "paused") {
    return "desktop paused";
  }
  if (session.status === "capturing" || session.lifecycle === "active") {
    return "desktop capturing";
  }
  return session.lifecycle;
}
