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
    const aboutMe = await service.retrieve(
      "user_1",
      [uploaded.id],
      "Tell me about yourself.",
    );
    expect(aboutMe.join(" ")).toContain("idempotency");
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

  test("indexes a PDF and keeps the stored upload reusable", async () => {
    const store = new MemoryKnowledgeStore();
    const service = new KnowledgeService(store);
    const pdf = makePdf("Fixture notes about queue retries.");
    const uploaded = await service.upload("user_1", "Dev", {
      filename: "fixture-notes.pdf",
      mimeType: "application/pdf",
      contentBase64: Buffer.from(pdf).toString("base64"),
    });
    expect(uploaded.status).toBe("pending");

    const indexed = await service.index("user_1", uploaded.id);
    expect(indexed.status).toBe("ready");
    const stored = await store.get("user_1", uploaded.id);
    expect(stored?.contentBytes?.byteLength).toBe(pdf.byteLength);
    expect(stored?.status).toBe("ready");

    const again = await service.index("user_1", uploaded.id);
    expect(again.status).toBe("ready");
    const chunks = await service.retrieve("user_1", [uploaded.id], "retries");
    expect(chunks.join(" ")).toContain("queue retries");
  });

  test("reuses an identical previous upload instead of storing it twice", async () => {
    const service = new KnowledgeService(new MemoryKnowledgeStore());
    const pdf = makePdf("Reusable fixture document.");
    const first = await service.upload("user_1", "Dev", {
      filename: "fixture-notes.pdf",
      mimeType: "application/pdf",
      contentBase64: Buffer.from(pdf).toString("base64"),
    });
    await service.index("user_1", first.id);
    const second = await service.upload("user_1", "Dev", {
      filename: "fixture-notes.pdf",
      mimeType: "application/pdf",
      contentBase64: Buffer.from(pdf).toString("base64"),
    });
    expect(second.id).toBe(first.id);
    expect(second.status).toBe("ready");
    expect((await service.list("user_1")).length).toBe(1);
  });

  test("keeps CV experience and education when a longer knowledge base is also selected", async () => {
    const service = new KnowledgeService(new MemoryKnowledgeStore());
    const knowledgeBase = await service.upload("user_1", "Dev", {
      filename: "career-knowledge-base.md",
      mimeType: "text/markdown",
      contentBase64: encode(
        Array.from(
          { length: 40 },
          (_, index) =>
            `Knowledge note ${index + 1}. ${"The candidate is motivated by technical growth and platform work. ".repeat(8)}`,
        ).join("\n\n"),
      ),
    });
    const cv = await service.upload("user_1", "Dev", {
      filename: "candidate-cv.md",
      mimeType: "text/markdown",
      contentBase64: encode(
        [
          "Professional summary. Fullstack software engineer with experience at Script Assist.",
          "Built payment workflows and partner APIs at Script Assist.",
          "Junior developer work on authorisation and clinical documents.",
          "Education. MSc Aerospace Engineering, Brunel University. BEng Mechanical Engineering, University of Warwick.",
        ].join("\n\n"),
      ),
    });
    await service.index("user_1", knowledgeBase.id);
    await service.index("user_1", cv.id);
    const hits = await service.retrieveHits(
      "user_1",
      [knowledgeBase.id, cv.id],
      "Tell me about yourself.",
    );
    const joined = hits.map((hit) => hit.excerpt).join(" ");
    expect(hits.some((hit) => hit.sourceId === cv.id)).toBe(true);
    expect(joined).toContain("Script Assist");
    expect(joined).toContain("Brunel University");
    expect(joined).toContain("University of Warwick");
  });

  test("marks interrupted processing as failed instead of leaving it stuck", async () => {
    const store = new MemoryKnowledgeStore();
    const service = new KnowledgeService(store);
    const uploaded = await service.upload("user_1", "Dev", {
      filename: "notes.md",
      mimeType: "text/markdown",
      contentBase64: encode("# Retry policy\nUse idempotency keys."),
    });
    const stored = await store.get("user_1", uploaded.id);
    if (!stored) {
      throw new Error("expected stored source");
    }
    stored.status = "processing";
    stored.updatedAt = new Date(Date.now() - 120_000).toISOString();
    await store.save(stored);

    const listed = await service.list("user_1");
    expect(listed[0]?.status).toBe("failed");
    expect(listed[0]?.errorMessage).toContain("interrupted");
  });
});

function makePdf(text: string): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td (${text.replace(/[()\\]/g, "")}) Tj ET`;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xrefStart = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}
