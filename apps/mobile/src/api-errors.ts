import { API_URL } from "./config";

export const LOCAL_API_UNREACHABLE = `Cannot reach the local API at ${API_URL}. Sign-in and live updates are accepted only from this machine. Keep EXPO_PUBLIC_API_URL on http://127.0.0.1:3001 for Expo on this computer or an emulator on the same machine. A phone on the LAN cannot reach this API.`;

export function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message.toLowerCase();
  return (
    error.name === "TypeError" ||
    message.includes("network request failed") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("econnrefused")
  );
}

export function describeApiFailure(
  error: unknown,
  fallback = "The API request failed.",
): string {
  if (isNetworkFailure(error)) {
    return LOCAL_API_UNREACHABLE;
  }
  if (error instanceof Error && error.message.trim()) {
    if (error.message === "Unauthorized") {
      return "Sign-in expired or was rejected. Sign in again on this machine.";
    }
    if (error.message === LOCAL_API_UNREACHABLE) {
      return error.message;
    }
    return error.message;
  }
  return fallback;
}
