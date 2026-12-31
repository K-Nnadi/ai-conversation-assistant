import { unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";
import type { AllowedUploadExtension } from "@conversation-assistant/shared";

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
  try {
    const pdf = await getDocumentProxy(bytes);
    const result = await extractText(pdf, { mergePages: true });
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
  }
}
