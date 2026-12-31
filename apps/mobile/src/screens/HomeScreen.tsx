import { SESSION_MODE_LABELS, type SessionMode } from "@conversation-assistant/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  listDrafts,
  listLiveSessions,
  type AuthUser,
  type SessionSummary,
} from "../api";
import { styles } from "../theme";

interface HomeScreenProps {
  user: AuthUser;
  onFollow: (session: SessionSummary) => void;
  onPrepare: (draftId?: string) => void;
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
      setError(loadError instanceof Error ? loadError.message : String(loadError));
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
        Signed in as {user.displayName} ({user.id}). This phone follows desktop
        capture and never starts the microphone.
      </Text>
      {error ? <Text style={styles.dangerText}>{error}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.label}>Active desktop sessions</Text>
        {live.length === 0 ? (
          <Text style={styles.muted}>
            No active session for this account. Start capture on the desktop,
            then return here.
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
                {session.lifecycle}
              </Text>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Saved drafts</Text>
        {drafts.length === 0 ? (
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
