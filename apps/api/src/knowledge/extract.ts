import { unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";
import type { AllowedUploadExtension } from "@conversation-assistant/shared";

const PDF_EXTRACT_TIMEOUT_MS = 20_000;

export class ExtractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractError";
  }
}

export async function extractUploadText(
  extension: AllowedUploadExtension,
  bytes: Uint8Array,
): Promise<string> {
  if (extension === ".txt" || extension === ".md" || extension === ".markdown") {
    return decodeUtf8(bytes);
  }
  if (extension === ".docx") {
    return extractDocx(bytes);
  }
  return extractPdf(bytes);
}

export function extractHtmlText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractPlainText(body: string, contentType: string): string {
  const type = contentType.toLowerCase();
  if (type.includes("html")) {
    return extractHtmlText(body);
  }
  return body.replace(/\s+/g, " ").trim();
}

function decodeUtf8(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (text.includes("\u0000")) {
    throw new ExtractError("The file contains binary data and cannot be indexed.");
  }
  const trimmed = text.replace(/\u0000/g, "").trim();
  if (!trimmed) {
    throw new ExtractError("No extractable text was found in the file.");
  }
  return trimmed;
}

function extractDocx(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ExtractError("The Word document could not be read.");
  }
  const document = files["word/document.xml"];
  if (!document) {
    throw new ExtractError("The Word document could not be read.");
  }
  const xml = new TextDecoder("utf-8", { fatal: false }).decode(document);
  const text = xml
    .replace(/<w:tab\b[^/]*\/>/g, " ")
    .replace(/<w:br\b[^/]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) {
    throw new ExtractError("No extractable text was found in the Word document.");
  }
  return text;
}

async function extractPdf(bytes: Uint8Array): Promise<string> {
  // PDF.js transfers ownership of the buffer it is given. Keep the stored upload intact.
  const copy = bytes.slice();
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    pdf = await withTimeout(
      getDocumentProxy(copy),
      PDF_EXTRACT_TIMEOUT_MS,
      "PDF indexing timed out.",
    );
    const result = await withTimeout(
      extractText(pdf, { mergePages: true }),
      PDF_EXTRACT_TIMEOUT_MS,
      "PDF indexing timed out.",
    );
    const text = (Array.isArray(result.text) ? result.text.join(" ") : result.text)
      .replace(/\s+/g, " ")
      .trim();
    if (!text) {
      throw new ExtractError("No extractable text was found in the PDF.");
    }
    return text;
  } catch (error) {
    if (error instanceof ExtractError) {
      throw error;
    }
    throw new ExtractError("The PDF could not be read.");
  } finally {
    if (pdf) {
      try {
        await pdf.loadingTask.destroy();
      } catch {
        // The document may already be closed after a failed read.
      }
    }
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new ExtractError(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
