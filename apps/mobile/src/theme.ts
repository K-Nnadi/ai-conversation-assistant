import { StyleSheet } from "react-native";

export const colors = {
  background: "#0f1419",
  card: "#1a222c",
  border: "#2b3642",
  text: "#f4f7fb",
  muted: "#c5d0dc",
  accent: "#5eb0ef",
  good: "#3dd6c6",
  warn: "#e6c15a",
  bad: "#ef7a7a",
};

export const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
    gap: 12,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "700",
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  label: {
    color: colors.muted,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  body: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 22,
  },
  muted: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  input: {
    backgroundColor: "#12181f",
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  buttonText: {
    color: "#081018",
    fontWeight: "700",
    fontSize: 15,
  },
  secondaryButton: {
    backgroundColor: "transparent",
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  secondaryButtonText: {
    color: colors.text,
    fontWeight: "600",
    fontSize: 15,
  },
  dangerText: {
    color: colors.bad,
    fontSize: 14,
  },
  row: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  chatTurn: {
    gap: 8,
    marginBottom: 8,
  },
  chatRow: {
    maxWidth: "82%",
    gap: 4,
  },
  chatIncoming: {
    alignSelf: "flex-start",
  },
  chatOutgoing: {
    alignSelf: "flex-end",
  },
  chatBubble: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 22,
    paddingHorizontal: 12,
    paddingVertical: 8,
    overflow: "hidden",
  },
  chatIncomingBubble: {
    backgroundColor: "#2b3642",
    borderRadius: 18,
    borderBottomLeftRadius: 6,
  },
  chatOutgoingBubble: {
    backgroundColor: "#1d4f86",
    borderRadius: 18,
    borderBottomRightRadius: 6,
  },
  chatNote: {
    alignSelf: "flex-end",
  },
});
