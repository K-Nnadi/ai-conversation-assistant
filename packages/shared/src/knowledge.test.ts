import { describe, expect, test } from "bun:test";
import { MAX_UPLOAD_BYTES, validateUpload } from "./knowledge";

function pdfBytes(): Uint8Array {
  return new TextEncoder().encode("%PDF-1.4 sample");
}

function docxBytes(): Uint8Array {
  return new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
}

describe("upload validation", () => {
  test("accepts PDF, Word, Markdown, and text files", () => {
    expect(
      validateUpload({
        filename: "notes.pdf",
        mimeType: "application/pdf",
        bytes: pdfBytes(),
      }).ok,
    ).toBe(true);
    expect(
      validateUpload({
        filename: "cv.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        bytes: docxBytes(),
      }).ok,
    ).toBe(true);
    expect(
      validateUpload({
        filename: "prep.md",
        mimeType: "text/markdown",
        bytes: new TextEncoder().encode("# Notes"),
      }).ok,
    ).toBe(true);
    expect(
      validateUpload({
        filename: "prep.txt",
        mimeType: "text/plain",
        bytes: new TextEncoder().encode("plain notes"),
      }).ok,
    ).toBe(true);
  });

  test("rejects unsupported files", () => {
    const result = validateUpload({
      filename: "payload.exe",
      mimeType: "application/octet-stream",
      bytes: new Uint8Array([0x4d, 0x5a]),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("unsupported_file");
    }
  });

  test("rejects oversized files", () => {
    const result = validateUpload({
      filename: "huge.txt",
      mimeType: "text/plain",
      bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("file_too_large");
    }
  });

  test("rejects a PDF whose contents are not a PDF", () => {
    const result = validateUpload({
      filename: "notes.pdf",
      mimeType: "application/pdf",
      bytes: new TextEncoder().encode("not a pdf"),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("invalid_file");
    }
  });
});
