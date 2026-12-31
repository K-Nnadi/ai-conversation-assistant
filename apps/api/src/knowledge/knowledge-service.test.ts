import { describe, expect, test } from "bun:test";
import { zipSync } from "fflate";
import { KnowledgeService } from "./knowledge-service";
import { MemoryKnowledgeStore } from "./knowledge-store";

function encode(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

describe("knowledge upload and indexing", () => {
  test("rejects an unsupported upload", async () => {
    const service = new KnowledgeService(new MemoryKnowledgeStore());
    await expect(
      service.upload("user_1", "Dev", {
        filename: "payload.exe",
        mimeType: "application/octet-stream",
        contentBase64: Buffer.from([0x4d, 0x5a]).toString("base64"),
      }),
    ).rejects.toThrow("Unsupported file");
  });

  test("indexes markdown and reports readiness", async () => {
    const store = new MemoryKnowledgeStore();
    const service = new KnowledgeService(store);
    const uploaded = await service.upload("user_1", "Dev", {
      filename: "notes.md",
      mimeType: "text/markdown",
      contentBase64: encode("# Retry policy\nUse idempotency keys."),
    });
    expect(uploaded.status).toBe("pending");
    await expect(service.assertReady("user_1", [uploaded.id])).rejects.toThrow(
      "Process and index selected materials before starting the session.",
    );

    const indexed = await service.index("user_1", uploaded.id);
    expect(indexed.status).toBe("ready");
    expect(indexed.version).toBe(1);
    await service.assertReady("user_1", [uploaded.id]);
    const chunks = await service.retrieve("user_1", [uploaded.id], "idempotency");
    expect(chunks.join(" ")).toContain("idempotency");
  });

  test("indexes a Word document as untrusted text", async () => {
    const xml =
      '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Project Atlas uses a queue.</w:t></w:r></w:p></w:body></w:document>';
    const docx = zipSync({
      "word/document.xml": new TextEncoder().encode(xml),
    });
    const service = new KnowledgeService(new MemoryKnowledgeStore());
    const uploaded = await service.upload("user_1", "Dev", {
      filename: "project.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      contentBase64: Buffer.from(docx).toString("base64"),
    });
    const indexed = await service.index("user_1", uploaded.id);
    expect(indexed.status).toBe("ready");
    const chunks = await service.retrieve("user_1", [uploaded.id], "Atlas");
    expect(chunks.join(" ")).toContain("Project Atlas");
  });

  test("records a failed URL fetch", async () => {
    const service = new KnowledgeService(
      new MemoryKnowledgeStore(),
      null,
      (async () => new Response("nope", { status: 502 })) as unknown as typeof fetch,
    );
    const added = await service.addUrl("user_1", "Dev", {
      url: "https://example.com/missing",
    });
    await expect(service.index("user_1", added.id)).rejects.toThrow(
      "could not be fetched",
    );
    const listed = await service.list("user_1");
    expect(listed[0]?.status).toBe("failed");
    expect(listed[0]?.errorMessage).toContain("could not be fetched");
    await expect(service.assertReady("user_1", [added.id])).rejects.toThrow(
      "proceed without failed sources",
    );
    await service.assertReady("user_1", [added.id], true);
  });
});
