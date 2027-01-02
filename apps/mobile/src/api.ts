import { describeApiFailure } from "./api-errors";
import { API_URL } from "./config";
import { readSecret } from "./storage";

export const TOKEN_KEY = "conversation-assistant.token";
export const USER_KEY = "conversation-assistant.user";

export interface AuthStatus {
  development: boolean;
  firebase: boolean;
  mode: "development" | "firebase";
  message: string;
}

export interface AuthUser {
  id: string;
  displayName: string;
}

export interface PublicKnowledgeSource {
  id: number;
  kind: "file" | "url";
  title: string;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  sourceUrl: string | null;
  status: "pending" | "processing" | "ready" | "failed";
  errorMessage: string | null;
  fetchedAt: string | null;
  version: number;
}

export interface SessionSummary {
  id: number;
  lifecycle: string;
  status: string;
  config: {
    name: string;
    description: string;
    mode: string;
    history: "save" | "discard";
    sourceLanguage: string;
    readingLanguage: string;
    answerLanguage: string;
    translationMode: "off" | "questions" | "full";
    knowledgeSourceIds: number[];
    recordAudio: boolean;
    proceedWithoutFailedSources: boolean;
    proceedWithoutContext: boolean;
    answerStyle?: "talking_points" | "full_response";
  };
}

export interface ReadinessItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface HistoryListItem {
  id: number;
  name: string;
  description: string;
  mode: string;
  status: string;
  lifecycle: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  recordAudio: boolean;
  hasRecording: boolean;
}

export interface HistoryDetail extends HistoryListItem {
  sourceLanguage: string;
  readingLanguage: string;
  answerLanguage: string;
  translationMode: string;
  transcript: Array<{ segmentId: string; text: string; startedAtMs: number }>;
  translations: Array<{
    segmentId: string | null;
    text: string;
    targetLanguage: string | null;
  }>;
  questions: Array<{ questionId: string; text: string; manual: boolean }>;
  answers: Array<{
    answerId: string;
    questionId: string | null;
    text: string;
    sources: Array<{
      sourceId: number;
      title: string;
      url: string | null;
      excerpt: string;
    }>;
    knowledgeMissing: boolean;
  }>;
  sources: Array<{
    id: number;
    title: string;
    kind: string;
    sourceUrl: string | null;
    status: string;
    version: number;
    fetchedAt: string | null;
    excerpt: string | null;
  }>;
  summary: string | null;
  summaryStatus: string;
  summaryError: string | null;
  feedback: string | null;
  unansweredQuestions: string[];
  followUps: string[];
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const response = await apiFetch("/v1/auth");
  if (!response.ok) {
    throw new Error(await readError(response, "Unable to read sign-in options from the API"));
  }
  return (await response.json()) as AuthStatus;
}

export async function loginDevelopment(input: {
  displayName: string;
  userId: string;
}): Promise<{ token: string; user: AuthUser; mode: string }> {
  const response = await apiFetch("/v1/auth/dev", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new Error(await readError(response, "Development sign-in failed"));
  }
  return (await response.json()) as {
    token: string;
    user: AuthUser;
    mode: string;
  };
}

export async function apiJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await readSecret(TOKEN_KEY);
  if (!token) {
    throw new Error("Sign in before using the companion.");
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await apiFetch(path, {
    ...init,
    headers,
  });
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, init);
  } catch (error) {
    throw new Error(describeApiFailure(error));
  }
}

async function readError(
  response: Response,
  fallback = `API request failed: ${response.status}`,
): Promise<string> {
  const text = await response.text();
  if (!text) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(text) as { message?: string | string[] };
    if (Array.isArray(parsed.message)) {
      return parsed.message.join(" ");
    }
    if (parsed.message) {
      return parsed.message;
    }
  } catch {
    return text;
  }
  return text;
}

export function listLiveSessions(): Promise<{ sessions: SessionSummary[] }> {
  return apiJson("/v1/sessions?lifecycle=live");
}

export function listDrafts(): Promise<{ sessions: SessionSummary[] }> {
  return apiJson("/v1/sessions");
}

export function getSession(id: number): Promise<SessionSummary> {
  return apiJson(`/v1/sessions/${id}`);
}

export function setSessionAnswerStyle(
  id: number,
  answerStyle: "talking_points" | "full_response",
): Promise<SessionSummary> {
  return apiJson(`/v1/sessions/${id}/answer-style`, {
    method: "POST",
    body: JSON.stringify({ answerStyle }),
  });
}

export function createDraft(
  body: Record<string, unknown>,
): Promise<SessionSummary> {
  return apiJson("/v1/sessions", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateDraft(
  id: number,
  body: Record<string, unknown>,
): Promise<SessionSummary> {
  return apiJson(`/v1/sessions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function getReadiness(
  id: number,
): Promise<{ ready: boolean; items: ReadinessItem[] }> {
  return apiJson(`/v1/sessions/${id}/readiness`);
}

export function markReady(id: number): Promise<SessionSummary> {
  return apiJson(`/v1/sessions/${id}/ready`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function listKnowledge(): Promise<{ sources: PublicKnowledgeSource[] }> {
  return apiJson("/v1/knowledge");
}

export function listSessionSources(
  id: number,
): Promise<{ sources: PublicKnowledgeSource[] }> {
  return apiJson(`/v1/sessions/${id}/sources`);
}

export function attachSessionSource(
  id: number,
  body: Record<string, unknown>,
): Promise<SessionSummary> {
  return apiJson(`/v1/sessions/${id}/sources`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function indexSessionSource(
  id: number,
  sourceId: number,
): Promise<PublicKnowledgeSource> {
  return apiJson(`/v1/sessions/${id}/sources/${sourceId}/index`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function detachSessionSource(
  id: number,
  sourceId: number,
): Promise<SessionSummary> {
  return apiJson(`/v1/sessions/${id}/sources/${sourceId}`, {
    method: "DELETE",
  });
}

export function replayEvents(
  id: number,
  afterSequence: number,
): Promise<{ events: unknown[] }> {
  return apiJson(
    `/v1/sessions/${id}/events?afterSequence=${encodeURIComponent(String(afterSequence))}`,
  );
}

export function listHistory(query: {
  q?: string;
  mode?: string;
  sort?: string;
  recording?: string;
}): Promise<{ sessions: HistoryListItem[] }> {
  const params = new URLSearchParams();
  if (query.q) {
    params.set("q", query.q);
  }
  if (query.mode) {
    params.set("mode", query.mode);
  }
  if (query.sort) {
    params.set("sort", query.sort);
  }
  if (query.recording) {
    params.set("recording", query.recording);
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return apiJson(`/v1/history${suffix}`);
}

export function getHistory(id: number): Promise<HistoryDetail> {
  return apiJson(`/v1/history/${id}`);
}

export function renameHistory(id: number, name: string): Promise<HistoryDetail> {
  return apiJson(`/v1/history/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function deleteHistory(id: number): Promise<{ ok: boolean }> {
  return apiJson(`/v1/history/${id}`, {
    method: "DELETE",
  });
}
