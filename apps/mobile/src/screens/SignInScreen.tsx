import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { getAuthStatus, loginDevelopment, TOKEN_KEY, USER_KEY } from "../api";
import { DEFAULT_DEV_USER_ID, firebasePublicConfig } from "../config";
import { writeJson, writeSecret } from "../storage";
import { styles } from "../theme";
import type { AuthUser } from "../api";

interface SignInScreenProps {
  onSignedIn: (user: AuthUser) => void;
}

export function SignInScreen({ onSignedIn }: SignInScreenProps) {
  const [displayName, setDisplayName] = useState("Mobile companion");
  const [userId, setUserId] = useState(DEFAULT_DEV_USER_ID);
  const [message, setMessage] = useState(
    "Firebase credentials are not configured. Sign in with the development account.",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const firebaseReady = Boolean(firebasePublicConfig());

  useEffect(() => {
    void getAuthStatus()
      .then((status) => setMessage(status.message))
      .catch(() => {
        setMessage(
          "Firebase credentials are not configured. Sign in with the development account.",
        );
      });
  }, []);

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const result = await loginDevelopment({
        displayName: displayName.trim() || "Mobile companion",
        userId: userId.trim() || DEFAULT_DEV_USER_ID,
      });
      await writeSecret(TOKEN_KEY, result.token);
      await writeJson(USER_KEY, result.user);
      onSignedIn(result.user);
    } catch (signInError) {
      setError(
        signInError instanceof Error ? signInError.message : String(signInError),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.screen, styles.content]}>
      <Text style={styles.title}>Conversation Assistant</Text>
      <Text style={styles.subtitle}>
        Companion mode follows a desktop session. This phone does not use the
        microphone.
      </Text>
      <View style={styles.card}>
        <Text style={styles.label}>Sign-in</Text>
        <Text style={styles.body}>
          {firebaseReady
            ? "Firebase public config is present, but this build still uses development sign-in until the API accepts Firebase tokens."
            : message}
        </Text>
        <Text style={styles.muted}>
          Use the same development user ID as the desktop overlay (`dev-user`) so
          this phone can see that account's sessions.
        </Text>
      </View>
      <Text style={styles.label}>Display name</Text>
      <TextInput
        style={styles.input}
        value={displayName}
        onChangeText={setDisplayName}
        autoCapitalize="words"
      />
      <Text style={styles.label}>Development user ID</Text>
      <TextInput
        style={styles.input}
        value={userId}
        onChangeText={setUserId}
        autoCapitalize="none"
      />
      {error ? <Text style={styles.dangerText}>{error}</Text> : null}
      <Pressable style={styles.button} disabled={busy} onPress={() => void signIn()}>
        <Text style={styles.buttonText}>
          {busy ? "Signing in…" : "Continue with development sign-in"}
        </Text>
      </Pressable>
    </View>
  );
}
