import {
  MAX_UPLOAD_BYTES,
  extensionOf,
  isAllowedUploadExtension,
  validateUpload,
} from "@conversation-assistant/shared";

export const ATTACHMENT_ACCEPT =
  ".pdf,.docx,.md,.markdown,.txt,application/pdf,text/plain,text/markdown";

export const EMPTY_DROP_MESSAGE =
  "Drop a PDF, Word, Markdown, or text file.";
export const UNSUPPORTED_DROP_MESSAGE =
  "Unsupported file. Upload a PDF, .docx, Markdown, or text file.";
export const READ_FAILURE_MESSAGE = "The file could not be read.";
export const FILE_TOO_LARGE_MESSAGE = "Files must be 10 MB or smaller.";
export const EMPTY_FILE_MESSAGE = "The selected file is empty.";

export interface AttachmentPayload {
  filename: string;
  mimeType?: string;
  contentBase64: string;
}

export interface DroppedPathFile {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

export function filenameFromPath(path: string): string {
  const trimmed = path.trim();
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

export function isAllowedAttachmentName(filename: string): boolean {
  return isAllowedUploadExtension(extensionOf(filename));
}

export function emptyDropError(fileCount: number): string | null {
  return fileCount > 0 ? null : EMPTY_DROP_MESSAGE;
}

export function unsupportedNameError(filename: string): string | null {
  if (!filename.trim()) {
    return EMPTY_DROP_MESSAGE;
  }
  return isAllowedAttachmentName(filename) ? null : UNSUPPORTED_DROP_MESSAGE;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function payloadFromBytes(
  filename: string,
  mimeType: string | undefined,
  bytes: Uint8Array,
): AttachmentPayload {
  const nameError = unsupportedNameError(filename);
  if (nameError) {
    throw new Error(nameError);
  }
  const validation = validateUpload({
    filename,
    mimeType,
    bytes,
  });
  if (!validation.ok) {
    throw new Error(validation.message);
  }
  return {
    filename: filename.trim(),
    mimeType: mimeType || validation.mimeType,
    contentBase64: bytesToBase64(bytes),
  };
}

export async function payloadFromBrowserFile(
  file: File | undefined,
): Promise<AttachmentPayload> {
  if (!file) {
    throw new Error(EMPTY_DROP_MESSAGE);
  }
  const nameError = unsupportedNameError(file.name);
  if (nameError) {
    throw new Error(nameError);
  }
  if (file.size === 0) {
    throw new Error(EMPTY_FILE_MESSAGE);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(FILE_TOO_LARGE_MESSAGE);
  }
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new Error(READ_FAILURE_MESSAGE);
  }
  return payloadFromBytes(file.name, file.type || undefined, new Uint8Array(buffer));
}

export function payloadFromDroppedPathFile(
  dropped: DroppedPathFile,
): AttachmentPayload {
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(dropped.contentBase64);
  } catch {
    throw new Error(READ_FAILURE_MESSAGE);
  }
  return payloadFromBytes(dropped.filename, dropped.mimeType, bytes);
}

export function isPointInRect(
  x: number,
  y: number,
  rect: { left: number; top: number; right: number; bottom: number },
): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function physicalToCssPoint(
  physicalX: number,
  physicalY: number,
  devicePixelRatio: number,
): { x: number; y: number } {
  const scale = devicePixelRatio > 0 ? devicePixelRatio : 1;
  return { x: physicalX / scale, y: physicalY / scale };
}

export type NativeAttachmentDropOwner = "start-prompt" | "prepare" | "none";

export function nativeAttachmentDropOwner(options: {
  startPromptOpen: boolean;
  prepareOpen: boolean;
}): NativeAttachmentDropOwner {
  if (options.startPromptOpen) {
    return "start-prompt";
  }
  if (options.prepareOpen) {
    return "prepare";
  }
  return "none";
}

let startPromptDropActive = false;

export function setStartPromptDropActive(active: boolean): void {
  startPromptDropActive = active;
}

export function isStartPromptDropActive(): boolean {
  return startPromptDropActive;
}

function decodeBase64(contentBase64: string): Uint8Array {
  const normalized = contentBase64.includes(",")
    ? contentBase64.slice(contentBase64.indexOf(",") + 1)
    : contentBase64;
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
