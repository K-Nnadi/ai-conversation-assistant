import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { describeApiFailure } from "../api-errors";
import { getAuthStatus, loginDevelopment, TOKEN_KEY, USER_KEY } from "../api";
import { API_URL, DEFAULT_DEV_USER_ID, firebasePublicConfig } from "../config";
import { PHONE_NOT_LISTENING } from "../companion-copy";
import { writeJson, writeSecret } from "../storage";
import { colors, styles } from "../theme";
import type { AuthUser } from "../api";

interface SignInScreenProps {
  onSignedIn: (user: AuthUser) => void;
}

export function SignInScreen({ onSignedIn }: SignInScreenProps) {
  const [displayName, setDisplayName] = useState("Mobile companion");
  const [userId, setUserId] = useState(DEFAULT_DEV_USER_ID);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const firebaseReady = Boolean(firebasePublicConfig());

  const checkApi = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const status = await getAuthStatus();
      setMessage(status.message);
    } catch (statusError) {
      setMessage(null);
      setError(describeApiFailure(statusError));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkApi();
  }, [checkApi]);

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
      setError(describeApiFailure(signInError, "Development sign-in failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Conversation Assistant</Text>
      <Text style={styles.subtitle}>{PHONE_NOT_LISTENING}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Sign-in</Text>
        {checking ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>Checking the local API…</Text>
          </View>
        ) : (
          <Text style={styles.body}>
            {firebaseReady
              ? "Firebase public config is present, but this build still uses development sign-in until the API accepts Firebase tokens."
              : message ??
                "The local API did not return sign-in options."}
          </Text>
        )}
        <Text style={styles.muted}>
          Use the same development user ID as the desktop overlay (`dev-user`) so
          this phone can see that account's sessions.
        </Text>
        <Text style={styles.muted}>API: {API_URL}</Text>
        <Text style={styles.muted}>
          The API accepts sign-in only from this machine. A phone on the LAN
          cannot reach it.
        </Text>
      </View>
      {error ? (
        <View style={styles.banner}>
          <Text style={styles.dangerText}>{error}</Text>
          <Pressable style={styles.secondaryButton} onPress={() => void checkApi()}>
            <Text style={styles.secondaryButtonText}>Retry API check</Text>
          </Pressable>
        </View>
      ) : null}
      <Text style={styles.label}>Display name</Text>
      <TextInput
        style={styles.input}
        value={displayName}
        onChangeText={setDisplayName}
        autoCapitalize="words"
        placeholderTextColor={colors.muted}
      />
      <Text style={styles.label}>Development user ID</Text>
      <TextInput
        style={styles.input}
        value={userId}
        onChangeText={setUserId}
        autoCapitalize="none"
        placeholderTextColor={colors.muted}
      />
      <Pressable
        style={styles.button}
        disabled={busy || checking}
        onPress={() => void signIn()}
      >
        <Text style={styles.buttonText}>
          {busy ? "Signing in…" : "Continue with development sign-in"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
