import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaView } from "react-native";
import {
  USER_KEY,
  TOKEN_KEY,
  type AuthUser,
  type SessionSummary,
} from "./src/api";
import { deleteSecret, readJson, readSecret } from "./src/storage";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { LiveScreen } from "./src/screens/LiveScreen";
import { PrepScreen } from "./src/screens/PrepScreen";
import { SignInScreen } from "./src/screens/SignInScreen";
import { colors, styles } from "./src/theme";

type Route =
  | { name: "boot" }
  | { name: "signin" }
  | { name: "home" }
  | { name: "live"; session: SessionSummary }
  | { name: "prep"; draftId?: number }
  | { name: "history"; sessionId?: number };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: "boot" });
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    void (async () => {
      const stored = await readJson<AuthUser>(USER_KEY);
      const token = await readSecret(TOKEN_KEY);
      if (stored?.id && token) {
        setUser(stored);
        setRoute({ name: "home" });
        return;
      }
      setRoute({ name: "signin" });
    })();
  }, []);

  async function signOut() {
    await deleteSecret(TOKEN_KEY);
    await deleteSecret(USER_KEY);
    setUser(null);
    setRoute({ name: "signin" });
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      {route.name === "boot" ? (
        <View style={[styles.screen, { alignItems: "center", justifyContent: "center" }]}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : null}
      {route.name === "signin" ? (
        <SignInScreen
          onSignedIn={(next) => {
            setUser(next);
            setRoute({ name: "home" });
          }}
        />
      ) : null}
      {route.name === "home" && user ? (
        <HomeScreen
          user={user}
          onFollow={(session) => setRoute({ name: "live", session })}
          onPrepare={(draftId) => setRoute({ name: "prep", draftId })}
          onHistory={() => setRoute({ name: "history" })}
          onSignOut={() => {
            void signOut();
          }}
        />
      ) : null}
      {route.name === "live" ? (
        <LiveScreen
          session={route.session}
          onBack={() => setRoute({ name: "home" })}
          onReviewHistory={(sessionId) => setRoute({ name: "history", sessionId })}
        />
      ) : null}
      {route.name === "prep" ? (
        <PrepScreen
          draftId={route.draftId}
          onBack={() => setRoute({ name: "home" })}
        />
      ) : null}
      {route.name === "history" ? (
        <HistoryScreen
          initialSessionId={route.sessionId}
          onBack={() => setRoute({ name: "home" })}
        />
      ) : null}
    </SafeAreaView>
  );
}
