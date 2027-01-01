import { describe, expect, test } from "bun:test";
import { MAX_UPLOAD_BYTES } from "@conversation-assistant/shared";
import {
  EMPTY_DROP_MESSAGE,
  EMPTY_FILE_MESSAGE,
  FILE_TOO_LARGE_MESSAGE,
  READ_FAILURE_MESSAGE,
  UNSUPPORTED_DROP_MESSAGE,
  emptyDropError,
  filenameFromPath,
  isAllowedAttachmentName,
  isPointInRect,
  isStartPromptDropActive,
  nativeAttachmentDropOwner,
  payloadFromBrowserFile,
  payloadFromBytes,
  payloadFromDroppedPathFile,
  physicalToCssPoint,
  setStartPromptDropActive,
  unsupportedNameError,
} from "./attachment-drop";

function pdfFile(name = "notes.pdf"): File {
  return new File(["%PDF-1.4 sample"], name, { type: "application/pdf" });
}

describe("attachment drop helpers", () => {
  test("accepts the same names as the file picker", () => {
    expect(isAllowedAttachmentName("notes.pdf")).toBe(true);
    expect(isAllowedAttachmentName("cv.docx")).toBe(true);
    expect(isAllowedAttachmentName("prep.md")).toBe(true);
    expect(isAllowedAttachmentName("prep.markdown")).toBe(true);
    expect(isAllowedAttachmentName("prep.txt")).toBe(true);
    expect(isAllowedAttachmentName("payload.exe")).toBe(false);
    expect(unsupportedNameError("payload.exe")).toBe(UNSUPPORTED_DROP_MESSAGE);
  });

  test("reads a Windows or POSIX dropped path as a filename", () => {
    expect(filenameFromPath("C:\\Users\\dev\\notes.md")).toBe("notes.md");
    expect(filenameFromPath("/tmp/notes.md")).toBe("notes.md");
  });

  test("rejects an empty drop", () => {
    expect(emptyDropError(0)).toBe(EMPTY_DROP_MESSAGE);
    expect(emptyDropError(1)).toBeNull();
  });

  test("builds an attach payload from a supported browser file", async () => {
    const payload = await payloadFromBrowserFile(pdfFile());
    expect(payload.filename).toBe("notes.pdf");
    expect(payload.mimeType).toBe("application/pdf");
    expect(payload.contentBase64.length).toBeGreaterThan(0);
  });

  test("rejects unsupported, empty, and oversized browser files", async () => {
    await expect(
      payloadFromBrowserFile(
        new File(["MZ"], "payload.exe", { type: "application/octet-stream" }),
      ),
    ).rejects.toThrow(UNSUPPORTED_DROP_MESSAGE);
    await expect(
      payloadFromBrowserFile(new File([], "notes.txt", { type: "text/plain" })),
    ).rejects.toThrow(EMPTY_FILE_MESSAGE);
    await expect(
      payloadFromBrowserFile(
        new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "huge.txt", {
          type: "text/plain",
        }),
      ),
    ).rejects.toThrow(FILE_TOO_LARGE_MESSAGE);
  });

  test("rejects a missing browser file as an empty drop", async () => {
    await expect(payloadFromBrowserFile(undefined)).rejects.toThrow(
      EMPTY_DROP_MESSAGE,
    );
  });

  test("rejects a PDF whose contents are not a PDF", () => {
    expect(() =>
      payloadFromBytes(
        "notes.pdf",
        "application/pdf",
        new TextEncoder().encode("not a pdf"),
      ),
    ).toThrow("The file contents do not match the selected file type.");
  });

  test("rebuilds a payload from a native dropped-path read", () => {
    const payload = payloadFromDroppedPathFile({
      filename: "prep.md",
      mimeType: "text/markdown",
      contentBase64: btoa("# Notes"),
    });
    expect(payload.filename).toBe("prep.md");
    expect(payload.contentBase64).toBe(btoa("# Notes"));
  });

  test("reports a read failure for invalid native file bytes", () => {
    expect(() =>
      payloadFromDroppedPathFile({
        filename: "prep.md",
        mimeType: "text/markdown",
        contentBase64: "%%%",
      }),
    ).toThrow(READ_FAILURE_MESSAGE);
  });

  test("maps a physical drop point onto the drop zone", () => {
    const point = physicalToCssPoint(200, 100, 2);
    expect(point).toEqual({ x: 100, y: 50 });
    expect(
      isPointInRect(100, 50, { left: 80, top: 40, right: 180, bottom: 90 }),
    ).toBe(true);
    expect(
      isPointInRect(10, 10, { left: 80, top: 40, right: 180, bottom: 90 }),
    ).toBe(false);
  });

  test("gives a native drop to the visible Start prompt", () => {
    expect(
      nativeAttachmentDropOwner({ startPromptOpen: true, prepareOpen: true }),
    ).toBe("start-prompt");
    expect(
      nativeAttachmentDropOwner({ startPromptOpen: true, prepareOpen: false }),
    ).toBe("start-prompt");
    expect(
      nativeAttachmentDropOwner({ startPromptOpen: false, prepareOpen: true }),
    ).toBe("prepare");
    expect(
      nativeAttachmentDropOwner({ startPromptOpen: false, prepareOpen: false }),
    ).toBe("none");
  });

  test("tracks whether the Start prompt owns native drops", () => {
    setStartPromptDropActive(false);
    expect(isStartPromptDropActive()).toBe(false);
    setStartPromptDropActive(true);
    expect(isStartPromptDropActive()).toBe(true);
    setStartPromptDropActive(false);
    expect(isStartPromptDropActive()).toBe(false);
  });
});
