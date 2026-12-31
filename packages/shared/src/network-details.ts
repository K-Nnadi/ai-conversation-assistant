export type NetworkDetailsMode = "redacted" | "raw";

export const ENCRYPTED_PLACEHOLDER = "[encrypted]";

const SECRET_QUERY_PATTERN =
  /([?&](?:token|access_token|refresh_token|authorization|api[_-]?key|password|secret)=)[^&]*/gi;

export function parseNetworkDetailsMode(
  value: string | undefined | null,
): NetworkDetailsMode {
  return String(value ?? "")
    .trim()
    .toLowerCase() === "raw"
    ? "raw"
    : "redacted";
}

export function readNetworkDetailsMode(
  env: Record<string, string | undefined> = {},
): NetworkDetailsMode {
  return parseNetworkDetailsMode(
    env.NETWORK_DETAILS ?? env.VITE_NETWORK_DETAILS ?? env.EXPO_PUBLIC_NETWORK_DETAILS,
  );
}

export function redactNetworkUrl(
  url: string,
  mode: NetworkDetailsMode = "redacted",
): string {
  if (mode === "raw") {
    return url;
  }
  return url.replace(SECRET_QUERY_PATTERN, `$1${ENCRYPTED_PLACEHOLDER}`);
}

export function maskSecretValue(
  value: string,
  mode: NetworkDetailsMode = "redacted",
): string {
  return mode === "raw" ? value : ENCRYPTED_PLACEHOLDER;
}
