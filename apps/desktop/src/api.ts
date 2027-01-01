const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001";

let cachedToken: string | null = null;

export async function login(): Promise<string> {
  if (cachedToken) {
    return cachedToken;
  }
  const response = await fetch(`${API_URL}/v1/auth/dev`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ displayName: "Desktop overlay" }),
  });
  if (!response.ok) {
    throw new Error("Unable to sign in to the local API");
  }
  const body = (await response.json()) as { token: string };
  cachedToken = body.token;
  return body.token;
}

export async function apiJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await login();
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await fetch(`${API_URL}${path}`, {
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

export async function apiBlob(path: string): Promise<Blob> {
  const token = await login();
  const response = await fetch(`${API_URL}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  return response.blob();
}

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  if (!text) {
    return `API request failed: ${response.status}`;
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
  createdAt: string;
  updatedAt: string;
  excerpt?: string | null;
}

export interface DraftSession {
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
    interviewRole: string;
    interviewRoleFamily: string;
    knowledgeSourceIds: number[];
    recordAudio: boolean;
    proceedWithoutFailedSources: boolean;
    proceedWithoutContext: boolean;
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

export function listKnowledge(): Promise<{ sources: PublicKnowledgeSource[] }> {
  return apiJson("/v1/knowledge");
}

export function createDraft(body: Record<string, unknown>): Promise<DraftSession> {
  return apiJson("/v1/sessions", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateDraft(
  id: number,
  body: Record<string, unknown>,
): Promise<DraftSession> {
  return apiJson(`/v1/sessions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function listDrafts(): Promise<{ sessions: DraftSession[] }> {
  return apiJson("/v1/sessions");
}

export function getReadiness(
  id: number,
): Promise<{ ready: boolean; items: ReadinessItem[] }> {
  return apiJson(`/v1/sessions/${id}/readiness`);
}

export function markReady(id: number): Promise<DraftSession> {
  return apiJson(`/v1/sessions/${id}/ready`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function listSessionSources(
  id: number,
): Promise<{ sources: PublicKnowledgeSource[] }> {
  return apiJson(`/v1/sessions/${id}/sources`);
}

export function attachSessionSource(
  id: number,
  body: Record<string, unknown>,
): Promise<DraftSession> {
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
): Promise<DraftSession> {
  return apiJson(`/v1/sessions/${id}/sources/${sourceId}`, {
    method: "DELETE",
  });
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

export function exportHistory(id: number): Promise<HistoryDetail> {
  return apiJson(`/v1/history/${id}/export`);
}

export function deleteHistory(id: number): Promise<{ ok: boolean }> {
  return apiJson(`/v1/history/${id}`, {
    method: "DELETE",
  });
}

export function deleteHistoryRecording(id: number): Promise<{ ok: boolean }> {
  return apiJson(`/v1/history/${id}/recording`, {
    method: "DELETE",
  });
}

export function getHistoryRecording(id: number): Promise<Blob> {
  return apiBlob(`/v1/history/${id}/recording`);
}
