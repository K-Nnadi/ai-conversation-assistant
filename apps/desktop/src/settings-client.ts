const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001";

export interface PublicKeyStatus {
  set: boolean;
  hint: string | null;
  source: "saved" | "environment" | null;
}

export interface PublicTranscriptionSettings {
  provider: "auto" | "deepgram" | "openai" | "windows-speech";
  deepgram: PublicKeyStatus;
  openai: PublicKeyStatus;
  activeProvider: string;
}

async function login(): Promise<string> {
  const response = await fetch(`${API_URL}/v1/auth/dev`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ displayName: "Desktop overlay" }),
  });
  if (!response.ok) {
    throw new Error("Unable to sign in to the local API");
  }
  const body = (await response.json()) as { token: string };
  return body.token;
}

async function authorized<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await login();
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error((await response.text()) || `API request failed: ${response.status}`);
  }
  return (await response.json()) as T;
}

export function getTranscriptionSettings(): Promise<PublicTranscriptionSettings> {
  return authorized("/v1/settings/transcription");
}

export function saveTranscriptionSettings(input: {
  provider: PublicTranscriptionSettings["provider"];
  apiKey?: string;
}): Promise<PublicTranscriptionSettings> {
  return authorized("/v1/settings/transcription", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function clearTranscriptionKey(
  provider: "deepgram" | "openai" | "all",
): Promise<PublicTranscriptionSettings> {
  return authorized(`/v1/settings/transcription/keys/${provider}`, {
    method: "DELETE",
    body: JSON.stringify({}),
  });
}
