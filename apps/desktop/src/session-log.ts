import {
  sessionEventEnvelopeSchema,
  type SessionEventEnvelope,
} from "@conversation-assistant/realtime-protocol";
import {
  ENCRYPTED_PLACEHOLDER,
  parseNetworkDetailsMode,
  redactNetworkUrl,
  type NetworkDetailsMode,
} from "@conversation-assistant/shared";

const LOG_PREFIX = "[overlay]";
const RAW_PREVIEW_LIMIT = 400;
const SECRET_KEY_PATTERN =
  /^(token|authorization|password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)$/i;
const AUDIO_KEY_PATTERN = /^(payload|pcm|pcmBase64|audio|audioBase64)$/i;
const TEXT_KEY_PATTERN = /^(text|delta|excerpt|message)$/i;

export type IncomingSessionInspection =
  | { ok: true; event: SessionEventEnvelope }
  | {
      ok: false;
      kind: "json" | "schema";
      details: Record<string, unknown>;
    };

export function currentNetworkDetailsMode(): NetworkDetailsMode {
  const viteEnv =
    typeof import.meta !== "undefined"
      ? (import.meta as ImportMeta & { env?: Record<string, string | undefined> })
          .env
      : undefined;
  const processValue =
    typeof process !== "undefined"
      ? process.env.NETWORK_DETAILS ?? process.env.VITE_NETWORK_DETAILS
      : undefined;
  return parseNetworkDetailsMode(
    processValue ?? viteEnv?.VITE_NETWORK_DETAILS ?? viteEnv?.NETWORK_DETAILS,
  );
}

export function inspectIncomingSessionMessage(
  raw: string,
): IncomingSessionInspection {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      kind: "json",
      details: {
        error: errorMessage(error),
        rawLength: raw.length,
        rawPreview: redactRawPreview(raw),
      },
    };
  }

  const result = sessionEventEnvelopeSchema.safeParse(parsed);
  if (result.success) {
    return { ok: true, event: result.data };
  }

  return {
    ok: false,
    kind: "schema",
    details: {
      issues: summarizeZodIssues(result.error.issues),
      envelope: summarizeEnvelope(parsed),
    },
  };
}

export function logIncomingSessionFailure(
  inspection: Extract<IncomingSessionInspection, { ok: false }>,
): void {
  if (inspection.kind === "json") {
    console.error(`${LOG_PREFIX} websocket JSON parse failed`, inspection.details);
    return;
  }
  console.error(
    `${LOG_PREFIX} session event schema parse failed`,
    inspection.details,
  );
}

export function logDesktopInfo(
  message: string,
  details?: Record<string, unknown> | unknown,
): void {
  if (details === undefined) {
    console.info(`${LOG_PREFIX} ${message}`);
    return;
  }
  console.info(`${LOG_PREFIX} ${message}`, sanitizeLogValue(details));
}

export function logDesktopError(
  message: string,
  details?: Record<string, unknown> | unknown,
): void {
  if (details === undefined) {
    console.error(`${LOG_PREFIX} ${message}`);
    return;
  }
  console.error(`${LOG_PREFIX} ${message}`, sanitizeLogValue(details));
}

export function logDesktopWarning(
  message: string,
  details?: Record<string, unknown> | unknown,
): void {
  if (details === undefined) {
    console.warn(`${LOG_PREFIX} ${message}`);
    return;
  }
  console.warn(`${LOG_PREFIX} ${message}`, sanitizeLogValue(details));
}

export function summarizeEnvelope(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    return {
      valueType: value === null ? "null" : typeof value,
    };
  }

  const payload = value.payload;
  const payloadRecord = isRecord(payload) ? payload : null;
  return {
    sessionId: summarizeScalar(value.sessionId),
    sequence: summarizeScalar(value.sequence),
    eventId: typeof value.eventId === "string" ? value.eventId : summarizeScalar(value.eventId),
    payloadType: payloadRecord
      ? summarizeScalar(payloadRecord.type)
      : { valueType: payload === undefined ? "undefined" : typeof payload },
    keys: Object.keys(value),
  };
}

export function redactRawPreview(
  raw: string,
  mode: NetworkDetailsMode = currentNetworkDetailsMode(),
): string {
  let redacted = raw
    .replace(
      /("(?:payload|pcm|pcmBase64|audio|audioBase64)"\s*:\s*")([^"]{24,})(")/gi,
      "$1[redacted audio]$3",
    )
    .replace(
      /("(?:text|delta|excerpt)"\s*:\s*")([^"]*)(")/gi,
      "$1[redacted text]$3",
    );
  if (mode !== "raw") {
    redacted = redacted
      .replace(
        /("(?:token|authorization|password|secret|apiKey|api_key)"\s*:\s*")([^"]*)(")/gi,
        `$1${ENCRYPTED_PLACEHOLDER}$3`,
      )
      .replace(
        /([?&](?:token|access_token|refresh_token|authorization|api[_-]?key)=)[^&]*/gi,
        `$1${ENCRYPTED_PLACEHOLDER}`,
      );
  }
  if (redacted.length <= RAW_PREVIEW_LIMIT) {
    return redacted;
  }
  return `${redacted.slice(0, RAW_PREVIEW_LIMIT)}…`;
}

export function displayNetworkUrl(url: string): string {
  return redactNetworkUrl(url, currentNetworkDetailsMode());
}

function summarizeZodIssues(
  issues: ReadonlyArray<{
    path: PropertyKey[];
    code: string;
    message: string;
    expected?: unknown;
    received?: unknown;
  }>,
): Array<Record<string, unknown>> {
  return issues.map((issue) => {
    const summary: Record<string, unknown> = {
      path: issue.path.map(String),
      code: issue.code,
      message: issue.message,
    };
    if ("expected" in issue) {
      summary.expected = issue.expected;
    }
    if ("received" in issue) {
      summary.received = issue.received;
    }
    return summary;
  });
}

function summarizeScalar(value: unknown): Record<string, unknown> {
  return {
    value: isSafeScalar(value) ? value : undefined,
    valueType: value === null ? "null" : Array.isArray(value) ? "array" : typeof value,
  };
}

function isSafeScalar(value: unknown): boolean {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function sanitizeLogValue(value: unknown, key?: string): unknown {
  const mode = currentNetworkDetailsMode();
  if (typeof key === "string") {
    if (SECRET_KEY_PATTERN.test(key) && mode !== "raw") {
      return ENCRYPTED_PLACEHOLDER;
    }
    if (AUDIO_KEY_PATTERN.test(key) && typeof value === "string") {
      return `[redacted audio length=${value.length}]`;
    }
    if (TEXT_KEY_PATTERN.test(key) && typeof value === "string") {
      return `[redacted text length=${value.length}]`;
    }
  }

  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeLogValue(entry));
  }
  if (isRecord(value)) {
    const sanitized: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      sanitized[entryKey] = sanitizeLogValue(entryValue, entryKey);
    }
    return sanitized;
  }
  if (typeof value === "string") {
    const displayed =
      mode === "raw" ? value : redactNetworkUrl(value, mode);
    if (displayed.length > RAW_PREVIEW_LIMIT) {
      return `${displayed.slice(0, RAW_PREVIEW_LIMIT)}…`;
    }
    return displayed;
  }
  return value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
