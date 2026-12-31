export const API_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://127.0.0.1:3001";

export const DEFAULT_DEV_USER_ID = "dev-user";

export function firebasePublicConfig(): {
  apiKey: string;
  projectId: string;
} | null {
  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (!apiKey || !projectId) {
    return null;
  }
  return { apiKey, projectId };
}

export function websocketUrl(baseUrl: string = API_URL): string {
  return `${baseUrl.replace(/^http/, "ws")}/v1/realtime`;
}
