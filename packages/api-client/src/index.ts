/**
 * Thin typed HTTP helpers for the Phase 2 development API.
 * Provider credentials never leave the backend.
 */
export const API_CLIENT_STATUS = "phase-2" as const;

export interface ApiClientOptions {
  baseUrl: string;
  token?: string;
}

export async function apiFetch<T>(
  options: ApiClientOptions,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${options.baseUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`API request failed: ${response.status}`);
  }
  return (await response.json()) as T;
}
