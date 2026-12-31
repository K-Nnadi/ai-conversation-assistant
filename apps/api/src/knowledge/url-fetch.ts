import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { MAX_URL_BYTES } from "@conversation-assistant/shared";
import { extractPlainText } from "./extract";

export const PRIVATE_PAGE_MESSAGE =
  "This page is not publicly accessible. Upload an authorised copy instead of trying to bypass access.";

export class UrlFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UrlFetchError";
  }
}

export interface FetchedReference {
  url: string;
  title: string;
  text: string;
  contentType: string;
  byteSize: number;
  fetchedAt: string;
}

export async function fetchReferenceUrl(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FetchedReference> {
  let current = parseHttpUrl(rawUrl);
  for (let hop = 0; hop < 4; hop += 1) {
    await assertPublicHost(current.hostname);
    const response = await fetchImpl(current, {
      method: "GET",
      redirect: "manual",
      headers: {
        accept: "text/html,text/plain,text/markdown,application/pdf;q=0.8,*/*;q=0.1",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new UrlFetchError("The reference URL redirected without a destination.");
      }
      current = parseHttpUrl(new URL(location, current).toString());
      continue;
    }

    if (response.status === 401 || response.status === 403 || response.status === 407) {
      throw new UrlFetchError(PRIVATE_PAGE_MESSAGE);
    }

    if (!response.ok) {
      throw new UrlFetchError("The reference URL could not be fetched.");
    }

    const contentType = response.headers.get("content-type") ?? "text/plain";
    if (!isAllowedContentType(contentType)) {
      throw new UrlFetchError("The reference URL did not return readable text.");
    }

    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength === 0) {
      throw new UrlFetchError("The reference URL returned an empty page.");
    }
    if (buffer.byteLength > MAX_URL_BYTES) {
      throw new UrlFetchError("The reference URL is larger than 2 MB.");
    }

    const body = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
    const text = extractPlainText(body, contentType);
    if (!text) {
      throw new UrlFetchError("No extractable text was found at the reference URL.");
    }

    return {
      url: current.toString(),
      title: current.hostname,
      text,
      contentType,
      byteSize: buffer.byteLength,
      fetchedAt: new Date().toISOString(),
    };
  }

  throw new UrlFetchError("The reference URL redirected too many times.");
}

function parseHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UrlFetchError("Enter a valid http or https URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UrlFetchError("Only http and https reference URLs are allowed.");
  }
  if (parsed.username || parsed.password) {
    throw new UrlFetchError("Reference URLs cannot include credentials.");
  }
  return parsed;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0" ||
    host === "metadata.google.internal"
  ) {
    throw new UrlFetchError("That reference URL is not allowed.");
  }

  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true })).map((entry) => entry.address);

  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new UrlFetchError("That reference URL is not allowed.");
  }
}

function isPrivateAddress(address: string): boolean {
  const normalized = address.toLowerCase();
  if (
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "0.0.0.0" ||
    normalized === "::" ||
    normalized.startsWith("10.") ||
    normalized.startsWith("192.168.") ||
    normalized.startsWith("169.254.") ||
    normalized.startsWith("127.") ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:") ||
    normalized.startsWith("ff")
  ) {
    return true;
  }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
  if (mapped) {
    return isPrivateAddress(mapped[1] ?? "");
  }
  const match = /^172\.(\d+)\./.exec(normalized);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  const cgnat = /^100\.(\d+)\./.exec(normalized);
  if (cgnat) {
    const second = Number(cgnat[1]);
    return second >= 64 && second <= 127;
  }
  return false;
}

function isAllowedContentType(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return (
    type.includes("text/") ||
    type.includes("json") ||
    type.includes("xml") ||
    type.includes("markdown")
  );
}
