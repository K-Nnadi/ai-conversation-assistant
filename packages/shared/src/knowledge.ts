import { z } from "zod";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_URL_BYTES = 2 * 1024 * 1024;
export const MAX_KNOWLEDGE_SOURCES = 40;

export const ALLOWED_UPLOAD_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".md",
  ".markdown",
  ".txt",
] as const;

export type AllowedUploadExtension = (typeof ALLOWED_UPLOAD_EXTENSIONS)[number];

export const knowledgeSourceKindSchema = z.enum(["file", "url"]);
export type KnowledgeSourceKind = z.infer<typeof knowledgeSourceKindSchema>;

export const knowledgeIndexStatusSchema = z.enum([
  "pending",
  "processing",
  "ready",
  "failed",
]);
export type KnowledgeIndexStatus = z.infer<typeof knowledgeIndexStatusSchema>;

export const knowledgeUploadSchema = z.object({
  filename: z.string().trim().min(1).max(240),
  mimeType: z.string().trim().max(200).optional(),
  contentBase64: z.string().min(1),
});
export type KnowledgeUpload = z.infer<typeof knowledgeUploadSchema>;

export const knowledgeUrlSchema = z.object({
  url: z.string().trim().url().max(2000),
  title: z.string().trim().max(240).optional(),
});
export type KnowledgeUrlInput = z.infer<typeof knowledgeUrlSchema>;

const MIME_BY_EXTENSION: Record<AllowedUploadExtension, readonly string[]> = {
  ".pdf": ["application/pdf"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/zip",
  ],
  ".md": ["text/markdown", "text/plain", "text/x-markdown"],
  ".markdown": ["text/markdown", "text/plain", "text/x-markdown"],
  ".txt": ["text/plain"],
};

export interface UploadValidationInput {
  filename: string;
  mimeType?: string;
  bytes: Uint8Array;
}

export interface UploadValidationSuccess {
  ok: true;
  extension: AllowedUploadExtension;
  mimeType: string;
  byteSize: number;
}

export interface UploadValidationFailure {
  ok: false;
  code: "unsupported_file" | "file_too_large" | "empty_file" | "invalid_file";
  message: string;
}

export type UploadValidationResult =
  | UploadValidationSuccess
  | UploadValidationFailure;

export function extensionOf(filename: string): string {
  const trimmed = filename.trim().toLowerCase();
  const index = trimmed.lastIndexOf(".");
  if (index < 0) {
    return "";
  }
  return trimmed.slice(index);
}

export function isAllowedUploadExtension(
  extension: string,
): extension is AllowedUploadExtension {
  return (ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(extension);
}

export function validateUpload(
  input: UploadValidationInput,
): UploadValidationResult {
  const filename = input.filename.trim();
  if (!filename) {
    return {
      ok: false,
      code: "unsupported_file",
      message: "Choose a PDF, Word, Markdown, or text file.",
    };
  }

  const extension = extensionOf(filename);
  if (!isAllowedUploadExtension(extension)) {
    return {
      ok: false,
      code: "unsupported_file",
      message: "Unsupported file. Upload a PDF, .docx, Markdown, or text file.",
    };
  }

  if (input.bytes.byteLength === 0) {
    return {
      ok: false,
      code: "empty_file",
      message: "The selected file is empty.",
    };
  }

  if (input.bytes.byteLength > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      code: "file_too_large",
      message: "Files must be 10 MB or smaller.",
    };
  }

  const mimeType = input.mimeType?.trim().toLowerCase() ?? "";
  if (mimeType && mimeType !== "application/octet-stream") {
    const allowed = MIME_BY_EXTENSION[extension];
    if (!allowed.includes(mimeType) && !mimeType.startsWith("text/")) {
      if (extension === ".pdf" || extension === ".docx") {
        return {
          ok: false,
          code: "unsupported_file",
          message: "Unsupported file. Upload a PDF, .docx, Markdown, or text file.",
        };
      }
    }
  }

  if (!matchesMagic(extension, input.bytes)) {
    return {
      ok: false,
      code: "invalid_file",
      message: "The file contents do not match the selected file type.",
    };
  }

  return {
    ok: true,
    extension,
    mimeType: mimeType || defaultMime(extension),
    byteSize: input.bytes.byteLength,
  };
}

export function decodeBase64Bytes(contentBase64: string): Uint8Array {
  const normalized = contentBase64.includes(",")
    ? contentBase64.slice(contentBase64.indexOf(",") + 1)
    : contentBase64;
  const binary = globalThis.atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function defaultMime(extension: AllowedUploadExtension): string {
  switch (extension) {
    case ".pdf":
      return "application/pdf";
    case ".docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case ".md":
    case ".markdown":
      return "text/markdown";
    default:
      return "text/plain";
  }
}

function matchesMagic(
  extension: AllowedUploadExtension,
  bytes: Uint8Array,
): boolean {
  if (extension === ".pdf") {
    return startsWithAscii(bytes, "%PDF");
  }
  if (extension === ".docx") {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  }
  return !looksBinary(bytes);
}

function startsWithAscii(bytes: Uint8Array, prefix: string): boolean {
  if (bytes.length < prefix.length) {
    return false;
  }
  for (let index = 0; index < prefix.length; index += 1) {
    if (bytes[index] !== prefix.charCodeAt(index)) {
      return false;
    }
  }
  return true;
}

function looksBinary(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 800));
  let suspicious = 0;
  for (const value of sample) {
    if (value === 0) {
      return true;
    }
    if (value < 7 || (value > 14 && value < 32 && value !== 27)) {
      suspicious += 1;
    }
  }
  return suspicious / sample.length > 0.3;
}
