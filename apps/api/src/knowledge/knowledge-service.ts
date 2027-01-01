import {
  MAX_KNOWLEDGE_SOURCES,
  decodeBase64Bytes,
  knowledgeUploadSchema,
  knowledgeUrlSchema,
  validateUpload,
} from "@conversation-assistant/shared";
import { persistUser, resolveUserId } from "../db/persist";
import type { EntityId } from "../db/ids";
import type { DataSource } from "typeorm";
import { chunkText, retrieveRelevantChunks } from "./chunk";
import { ExtractError, extractUploadText } from "./extract";
import {
  checksumText,
  type KnowledgeStore,
} from "./knowledge-store";
import {
  toPublicSource,
  type KnowledgeChunkRecord,
  type KnowledgeHit,
  type PublicKnowledgeSource,
} from "./types";
import { UrlFetchError, fetchReferenceUrl } from "./url-fetch";

export class KnowledgeService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly dataSource: DataSource | null = null,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async list(userId: string): Promise<PublicKnowledgeSource[]> {
    await this.recoverInterrupted(userId);
    return (await this.store.list(userId)).map(toPublicSource);
  }

  async upload(
    userId: string,
    displayName: string,
    raw: unknown,
  ): Promise<PublicKnowledgeSource> {
    await this.ensureUser(userId, displayName);
    const input = knowledgeUploadSchema.parse(raw);
    const bytes = decodeBase64Bytes(input.contentBase64);
    const validation = validateUpload({
      filename: input.filename,
      mimeType: input.mimeType,
      bytes,
    });
    if (!validation.ok) {
      throw new Error(validation.message);
    }

    const existing = await this.findReusableFile(
      userId,
      input.filename,
      validation.byteSize,
      bytes,
    );
    if (existing) {
      return toPublicSource(existing);
    }

    await this.assertCapacity(userId);
    const now = new Date().toISOString();
    const source = {
      id: 0,
      userId,
      kind: "file" as const,
      title: input.filename,
      originalFilename: input.filename,
      mimeType: validation.mimeType,
      byteSize: validation.byteSize,
      sourceUrl: null,
      status: "pending" as const,
      errorMessage: null,
      contentBytes: bytes,
      extractedText: null,
      fetchedAt: null,
      version: 0,
      checksum: null,
      createdAt: now,
      updatedAt: now,
    };
    return toPublicSource(await this.store.save(source));
  }

  async addUrl(
    userId: string,
    displayName: string,
    raw: unknown,
  ): Promise<PublicKnowledgeSource> {
    await this.ensureUser(userId, displayName);
    const input = knowledgeUrlSchema.parse(raw);
    const existing = (await this.store.list(userId)).find(
      (source) => source.kind === "url" && source.sourceUrl === input.url,
    );
    if (existing) {
      return toPublicSource(existing);
    }
    await this.assertCapacity(userId);
    const now = new Date().toISOString();
    const source = {
      id: 0,
      userId,
      kind: "url" as const,
      title: input.title?.trim() || input.url,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      sourceUrl: input.url,
      status: "pending" as const,
      errorMessage: null,
      contentBytes: null,
      extractedText: null,
      fetchedAt: null,
      version: 0,
      checksum: null,
      createdAt: now,
      updatedAt: now,
    };
    return toPublicSource(await this.store.save(source));
  }

  async index(userId: string, id: EntityId): Promise<PublicKnowledgeSource> {
    const source = await this.requireOwned(userId, id);
    const storedBytes = source.contentBytes ? source.contentBytes.slice() : null;
    source.contentBytes = storedBytes;
    source.status = "processing";
    source.errorMessage = null;
    source.updatedAt = new Date().toISOString();
    Object.assign(source, await this.store.save(source));

    try {
      const extracted = await this.extract(source);
      const chunks = chunkText(extracted);
      if (chunks.length === 0) {
        throw new Error("No extractable text was found.");
      }
      const checksum = checksumText(extracted);
      const nextVersion = source.version + 1;
      source.contentBytes = storedBytes;
      source.extractedText = extracted;
      source.status = "ready";
      source.errorMessage = null;
      source.version = nextVersion;
      source.checksum = checksum;
      source.updatedAt = new Date().toISOString();
      await this.store.replaceChunks(source.id, chunks);
      await this.store.saveVersion({
        id: 0,
        sourceId: source.id,
        version: nextVersion,
        checksum,
        extractedText: extracted,
        fetchedAt: source.fetchedAt,
        sourceUrl: source.sourceUrl,
        title: source.title,
        createdAt: source.updatedAt,
      });
      return toPublicSource(await this.store.save(source));
    } catch (error) {
      source.contentBytes = storedBytes;
      source.status = "failed";
      source.extractedText = null;
      source.errorMessage =
        error instanceof Error ? error.message : "Indexing failed.";
      source.updatedAt = new Date().toISOString();
      try {
        await this.store.replaceChunks(source.id, []);
        await this.store.save(source);
      } catch {
        // Keep the thrown indexing error even if the failed status cannot be saved.
      }
      throw new Error(source.errorMessage);
    }
  }

  async indexMany(
    userId: string,
    ids: EntityId[],
  ): Promise<PublicKnowledgeSource[]> {
    const results: PublicKnowledgeSource[] = [];
    for (const id of ids) {
      try {
        results.push(await this.index(userId, id));
      } catch {
        const source = await this.store.get(userId, id);
        if (source) {
          results.push(toPublicSource(source));
        }
      }
    }
    return results;
  }

  async remove(userId: string, id: EntityId): Promise<void> {
    const deleted = await this.store.delete(userId, id);
    if (!deleted) {
      throw new Error("Knowledge source not found");
    }
  }

  async assertReady(
    userId: string,
    sourceIds: EntityId[],
    proceedWithoutFailed = false,
  ): Promise<void> {
    for (const id of sourceIds) {
      const source = await this.store.get(userId, id);
      if (!source) {
        throw new Error("A selected knowledge source was not found.");
      }
      if (source.status === "ready") {
        continue;
      }
      if (proceedWithoutFailed && source.status === "failed") {
        continue;
      }
      if (source.status === "failed") {
        throw new Error(
          `${source.title} failed to index. Retry, remove it, or proceed without failed sources.`,
        );
      }
      throw new Error(
        "Process and index selected materials before starting the session.",
      );
    }
  }

  async retrieve(
    userId: string,
    sourceIds: EntityId[],
    query: string,
    limit = 12,
  ): Promise<string[]> {
    const hits = await this.retrieveHits(userId, sourceIds, query, limit);
    return hits.map((hit) => hit.excerpt);
  }

  async retrieveHits(
    userId: string,
    sourceIds: EntityId[],
    query: string,
    limit = 12,
  ): Promise<KnowledgeHit[]> {
    if (sourceIds.length === 0) {
      return [];
    }
    const chunks = await this.store.listChunks(userId, sourceIds);
    const groups = sourceIds
      .map((sourceId) => chunks.filter((chunk) => chunk.sourceId === sourceId))
      .filter((group) => group.length > 0);
    const selected = selectAcrossSources(groups, query, limit);
    return selected.map((chunk) => ({
      sourceId: chunk.sourceId,
      title: chunk.title,
      url: chunk.sourceUrl,
      excerpt: chunk.text,
    }));
  }

  async freezeVersions(
    userId: string,
    sessionId: EntityId,
    sourceIds: EntityId[],
  ): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    for (const sourceId of sourceIds) {
      const source = await this.store.get(userId, sourceId);
      if (!source || source.status !== "ready") {
        continue;
      }
      const version = await this.store.latestVersion(sourceId);
      await this.dataSource.query(
        `INSERT INTO session_knowledge_sources (session_id, source_id, version_id)
         VALUES ($1,$2,$3)
         ON CONFLICT (session_id, source_id) WHERE deleted_at IS NULL DO UPDATE SET
           version_id = EXCLUDED.version_id,
           updated_at = NOW()`,
        [sessionId, sourceId, version?.id ?? null],
      );
    }
  }

  async sessionSources(
    userId: string,
    sessionId: EntityId,
  ): Promise<
    Array<
      PublicKnowledgeSource & {
        versionId: number | null;
        excerpt: string | null;
      }
    >
  > {
    await this.recoverInterrupted(userId);
    if (!this.dataSource) {
      const sources = await this.store.list(userId);
      return sources.map((source) => ({
        ...toPublicSource(source),
        versionId: null,
        excerpt: source.status === "ready" ? source.extractedText?.slice(0, 280) ?? null : null,
      }));
    }
    const rows = (await this.dataSource.query(
      `SELECT s.*, sk.version_id, v.extracted_text AS version_text, v.title AS version_title,
              v.source_url AS version_url, v.fetched_at AS version_fetched_at, v.version AS frozen_version
         FROM session_knowledge_sources sk
         JOIN knowledge_sources s ON s.id = sk.source_id
         LEFT JOIN knowledge_source_versions v ON v.id = sk.version_id
        WHERE sk.session_id = $1 AND s.user_id = $2
          AND sk.deleted_at IS NULL AND s.deleted_at IS NULL
        ORDER BY s.created_at`,
      [sessionId, (await resolveUserId(this.dataSource, userId)) ?? 0],
    )) as Array<Record<string, unknown>>;
    return rows.map((row) => {
      const source = toPublicSource({
        id: Number(row.id),
        userId,
        kind: row.kind as "file" | "url",
        title: String(row.version_title ?? row.title ?? ""),
        originalFilename: (row.original_filename as string | null) ?? null,
        mimeType: (row.mime_type as string | null) ?? null,
        byteSize: (row.byte_size as number | null) ?? null,
        sourceUrl: (row.version_url as string | null) ?? (row.source_url as string | null),
        status: row.status as PublicKnowledgeSource["status"],
        errorMessage: (row.error_message as string | null) ?? null,
        contentBytes: null,
        extractedText: null,
        fetchedAt: row.version_fetched_at
          ? new Date(String(row.version_fetched_at)).toISOString()
          : row.fetched_at
            ? new Date(String(row.fetched_at)).toISOString()
            : null,
        version: Number(row.frozen_version ?? row.version ?? 0),
        checksum: (row.checksum as string | null) ?? null,
        createdAt: new Date(String(row.created_at)).toISOString(),
        updatedAt: new Date(String(row.updated_at)).toISOString(),
      });
      const excerptSource =
        typeof row.version_text === "string"
          ? row.version_text
          : typeof row.extracted_text === "string"
            ? row.extracted_text
            : null;
      return {
        ...source,
        versionId: row.version_id == null ? null : Number(row.version_id),
        excerpt: excerptSource ? excerptSource.slice(0, 280) : null,
      };
    });
  }

  async attachToSession(
    userId: string,
    sessionId: EntityId,
    sourceId: EntityId,
  ): Promise<void> {
    const source = await this.requireOwned(userId, sourceId);
    if (!this.dataSource) {
      return;
    }
    await this.dataSource.query(
      `INSERT INTO session_knowledge_sources (session_id, source_id)
       VALUES ($1,$2)
       ON CONFLICT DO NOTHING`,
      [sessionId, source.id],
    );
  }

  async detachFromSession(
    userId: string,
    sessionId: EntityId,
    sourceId: EntityId,
  ): Promise<void> {
    await this.requireOwned(userId, sourceId);
    if (!this.dataSource) {
      return;
    }
    await this.dataSource.query(
      `UPDATE session_knowledge_sources
          SET deleted_at = NOW(), updated_at = NOW()
        WHERE session_id = $1 AND source_id = $2 AND deleted_at IS NULL`,
      [sessionId, sourceId],
    );
  }

  private async extract(
    source: Awaited<ReturnType<KnowledgeStore["get"]>> & object,
  ): Promise<string> {
    if (source.kind === "url") {
      if (!source.sourceUrl) {
        throw new UrlFetchError("The reference URL is missing.");
      }
      const fetched = await fetchReferenceUrl(source.sourceUrl, this.fetchImpl);
      source.byteSize = fetched.byteSize;
      source.mimeType = fetched.contentType;
      source.fetchedAt = fetched.fetchedAt;
      source.sourceUrl = fetched.url;
      if (!source.title || source.title === source.sourceUrl) {
        source.title = fetched.title;
      }
      return fetched.text;
    }

    if (!source.contentBytes || !source.originalFilename) {
      throw new ExtractError("The uploaded file is missing.");
    }
    const bytes = source.contentBytes.slice();
    const validation = validateUpload({
      filename: source.originalFilename,
      mimeType: source.mimeType ?? undefined,
      bytes,
    });
    if (!validation.ok) {
      throw new Error(validation.message);
    }
    return extractUploadText(validation.extension, bytes);
  }

  private async recoverInterrupted(userId: string): Promise<void> {
    const staleBefore = Date.now() - 60_000;
    for (const source of await this.store.list(userId)) {
      if (source.status !== "processing") {
        continue;
      }
      if (Date.parse(source.updatedAt) > staleBefore) {
        continue;
      }
      source.status = "failed";
      source.errorMessage = "Indexing was interrupted. Retry processing.";
      source.updatedAt = new Date().toISOString();
      await this.store.save(source);
    }
  }

  private async findReusableFile(
    userId: string,
    filename: string,
    byteSize: number,
    bytes: Uint8Array,
  ) {
    const sources = await this.store.list(userId);
    return (
      sources.find(
        (source) =>
          source.kind === "file" &&
          source.originalFilename === filename &&
          source.byteSize === byteSize &&
          source.contentBytes !== null &&
          sameBytes(source.contentBytes, bytes),
      ) ?? null
    );
  }

  private async requireOwned(userId: string, id: EntityId) {
    const source = await this.store.get(userId, id);
    if (!source) {
      throw new Error("Knowledge source not found");
    }
    return source;
  }

  private async assertCapacity(userId: string): Promise<void> {
    if ((await this.store.count(userId)) >= MAX_KNOWLEDGE_SOURCES) {
      throw new Error("Remove an existing knowledge source before adding another.");
    }
  }

  private async ensureUser(userId: string, displayName: string): Promise<void> {
    if (!this.dataSource) {
      return;
    }
    await persistUser(this.dataSource, userId, displayName);
  }
}

function selectAcrossSources(
  groups: KnowledgeChunkRecord[][],
  query: string,
  limit: number,
): KnowledgeChunkRecord[] {
  if (groups.length === 0 || limit <= 0) {
    return [];
  }
  const base = Math.max(1, Math.floor(limit / groups.length));
  const selected: KnowledgeChunkRecord[] = [];
  const leftovers: KnowledgeChunkRecord[] = [];
  for (const group of groups) {
    const pickedTexts = new Set(
      retrieveRelevantChunks(
        group.map((chunk) => chunk.text),
        query,
        Math.min(base, limit - selected.length),
      ),
    );
    for (const chunk of group) {
      if (pickedTexts.has(chunk.text) && selected.length < limit) {
        selected.push(chunk);
      } else {
        leftovers.push(chunk);
      }
    }
  }
  for (const chunk of leftovers) {
    if (selected.length >= limit) {
      break;
    }
    if (!selected.includes(chunk)) {
      selected.push(chunk);
    }
  }
  return selected;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}
