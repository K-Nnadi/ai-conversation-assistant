import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";

export default function App() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Conversation Assistant</Text>
      <Text style={styles.body}>
        Mobile companion stub for the Phase 0 compatibility spike. Pairing and
        live session views arrive in Phase 4.
      </Text>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0f1419",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  title: {
    color: "#f4f7fb",
    fontSize: 22,
    fontWeight: "600",
    marginBottom: 12,
  },
  body: {
    color: "#c5d0dc",
    fontSize: 15,
    textAlign: "center",
    lineHeight: 22,
  },
});
