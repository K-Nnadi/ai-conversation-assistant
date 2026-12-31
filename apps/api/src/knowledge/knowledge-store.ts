import { createHash, randomUUID } from "node:crypto";
import type { DataSource } from "typeorm";
import type {
  KnowledgeChunkRecord,
  KnowledgeSourceRecord,
  KnowledgeSourceVersion,
} from "./types";

export interface KnowledgeStore {
  list(userId: string): Promise<KnowledgeSourceRecord[]>;
  get(userId: string, id: string): Promise<KnowledgeSourceRecord | null>;
  count(userId: string): Promise<number>;
  save(source: KnowledgeSourceRecord): Promise<void>;
  delete(userId: string, id: string): Promise<boolean>;
  replaceChunks(sourceId: string, chunks: string[]): Promise<void>;
  listChunks(userId: string, sourceIds: string[]): Promise<KnowledgeChunkRecord[]>;
  saveVersion(version: KnowledgeSourceVersion): Promise<void>;
  latestVersion(sourceId: string): Promise<KnowledgeSourceVersion | null>;
  getVersion(versionId: string): Promise<KnowledgeSourceVersion | null>;
}

export function checksumText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export class MemoryKnowledgeStore implements KnowledgeStore {
  private readonly sources = new Map<string, KnowledgeSourceRecord>();
  private readonly chunks = new Map<string, string[]>();
  private readonly versions = new Map<string, KnowledgeSourceVersion>();

  async list(userId: string): Promise<KnowledgeSourceRecord[]> {
    return [...this.sources.values()]
      .filter((source) => source.userId === userId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async get(userId: string, id: string): Promise<KnowledgeSourceRecord | null> {
    const source = this.sources.get(id);
    if (!source || source.userId !== userId) {
      return null;
    }
    return source;
  }

  async count(userId: string): Promise<number> {
    return [...this.sources.values()].filter((source) => source.userId === userId)
      .length;
  }

  async save(source: KnowledgeSourceRecord): Promise<void> {
    this.sources.set(source.id, { ...source });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const source = await this.get(userId, id);
    if (!source) {
      return false;
    }
    this.sources.delete(id);
    this.chunks.delete(id);
    for (const [versionId, version] of this.versions) {
      if (version.sourceId === id) {
        this.versions.delete(versionId);
      }
    }
    return true;
  }

  async replaceChunks(sourceId: string, chunks: string[]): Promise<void> {
    this.chunks.set(sourceId, [...chunks]);
  }

  async listChunks(
    userId: string,
    sourceIds: string[],
  ): Promise<KnowledgeChunkRecord[]> {
    const chunks: KnowledgeChunkRecord[] = [];
    for (const sourceId of sourceIds) {
      const source = this.sources.get(sourceId);
      if (!source || source.userId !== userId || source.status !== "ready") {
        continue;
      }
      for (const text of this.chunks.get(sourceId) ?? []) {
        chunks.push({
          sourceId,
          title: source.title,
          sourceUrl: source.sourceUrl,
          version: source.version,
          text,
        });
      }
    }
    return chunks;
  }

  async saveVersion(version: KnowledgeSourceVersion): Promise<void> {
    this.versions.set(version.id, { ...version });
  }

  async latestVersion(sourceId: string): Promise<KnowledgeSourceVersion | null> {
    return (
      [...this.versions.values()]
        .filter((version) => version.sourceId === sourceId)
        .sort((left, right) => right.version - left.version)[0] ?? null
    );
  }

  async getVersion(versionId: string): Promise<KnowledgeSourceVersion | null> {
    return this.versions.get(versionId) ?? null;
  }
}

export class PostgresKnowledgeStore implements KnowledgeStore {
  constructor(private readonly dataSource: DataSource) {}

  async list(userId: string): Promise<KnowledgeSourceRecord[]> {
    const rows = (await this.dataSource.query(
      `SELECT * FROM knowledge_sources WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId],
    )) as KnowledgeRow[];
    return rows.map(fromRow);
  }

  async get(userId: string, id: string): Promise<KnowledgeSourceRecord | null> {
    const rows = (await this.dataSource.query(
      `SELECT * FROM knowledge_sources WHERE user_id = $1 AND id = $2`,
      [userId, id],
    )) as KnowledgeRow[];
    return rows[0] ? fromRow(rows[0]) : null;
  }

  async count(userId: string): Promise<number> {
    const rows = (await this.dataSource.query(
      `SELECT COUNT(*)::int AS count FROM knowledge_sources WHERE user_id = $1`,
      [userId],
    )) as Array<{ count: number }>;
    return rows[0]?.count ?? 0;
  }

  async save(source: KnowledgeSourceRecord): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO knowledge_sources (
          id, user_id, kind, title, original_filename, mime_type, byte_size,
          source_url, status, error_message, content_bytes, extracted_text,
          fetched_at, version, checksum, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          status = EXCLUDED.status,
          error_message = EXCLUDED.error_message,
          content_bytes = EXCLUDED.content_bytes,
          extracted_text = EXCLUDED.extracted_text,
          mime_type = EXCLUDED.mime_type,
          byte_size = EXCLUDED.byte_size,
          fetched_at = EXCLUDED.fetched_at,
          version = EXCLUDED.version,
          checksum = EXCLUDED.checksum,
          updated_at = EXCLUDED.updated_at`,
      [
        source.id,
        source.userId,
        source.kind,
        source.title,
        source.originalFilename,
        source.mimeType,
        source.byteSize,
        source.sourceUrl,
        source.status,
        source.errorMessage,
        copyContentBytes(source.contentBytes),
        source.extractedText,
        source.fetchedAt,
        source.version,
        source.checksum,
        source.createdAt,
        source.updatedAt,
      ],
    );
  }

  async delete(userId: string, id: string): Promise<boolean> {
    await this.dataSource.query(
      `DELETE FROM session_knowledge_sources WHERE source_id = $1`,
      [id],
    );
    const rows = (await this.dataSource.query(
      `DELETE FROM knowledge_sources WHERE user_id = $1 AND id = $2 RETURNING id`,
      [userId, id],
    )) as Array<{ id: string }>;
    return rows.length > 0;
  }

  async replaceChunks(sourceId: string, chunks: string[]): Promise<void> {
    await this.dataSource.query(`DELETE FROM knowledge_chunks WHERE source_id = $1`, [
      sourceId,
    ]);
    for (const [index, text] of chunks.entries()) {
      await this.dataSource.query(
        `INSERT INTO knowledge_chunks (id, source_id, chunk_index, text)
         VALUES ($1,$2,$3,$4)`,
        [randomUUID(), sourceId, index, text],
      );
    }
  }

  async listChunks(
    userId: string,
    sourceIds: string[],
  ): Promise<KnowledgeChunkRecord[]> {
    if (sourceIds.length === 0) {
      return [];
    }
    const rows = (await this.dataSource.query(
      `SELECT c.text, s.id AS source_id, s.title, s.source_url, s.version
         FROM knowledge_chunks c
         JOIN knowledge_sources s ON s.id = c.source_id
        WHERE s.user_id = $1
          AND s.status = 'ready'
          AND s.id = ANY($2::text[])
        ORDER BY c.source_id, c.chunk_index`,
      [userId, sourceIds],
    )) as Array<{
      text: string;
      source_id: string;
      title: string;
      source_url: string | null;
      version: number;
    }>;
    return rows.map((row) => ({
      sourceId: row.source_id,
      title: row.title,
      sourceUrl: row.source_url,
      version: row.version,
      text: row.text,
    }));
  }

  async saveVersion(version: KnowledgeSourceVersion): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO knowledge_source_versions (
          id, source_id, version, checksum, extracted_text, fetched_at,
          source_url, title, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (source_id, version) DO UPDATE SET
          checksum = EXCLUDED.checksum,
          extracted_text = EXCLUDED.extracted_text,
          fetched_at = EXCLUDED.fetched_at,
          source_url = EXCLUDED.source_url,
          title = EXCLUDED.title`,
      [
        version.id,
        version.sourceId,
        version.version,
        version.checksum,
        version.extractedText,
        version.fetchedAt,
        version.sourceUrl,
        version.title,
        version.createdAt,
      ],
    );
  }

  async latestVersion(sourceId: string): Promise<KnowledgeSourceVersion | null> {
    const rows = (await this.dataSource.query(
      `SELECT * FROM knowledge_source_versions
        WHERE source_id = $1
        ORDER BY version DESC
        LIMIT 1`,
      [sourceId],
    )) as VersionRow[];
    return rows[0] ? versionFromRow(rows[0]) : null;
  }

  async getVersion(versionId: string): Promise<KnowledgeSourceVersion | null> {
    const rows = (await this.dataSource.query(
      `SELECT * FROM knowledge_source_versions WHERE id = $1`,
      [versionId],
    )) as VersionRow[];
    return rows[0] ? versionFromRow(rows[0]) : null;
  }
}

interface KnowledgeRow {
  id: string;
  user_id: string;
  kind: KnowledgeSourceRecord["kind"];
  title: string;
  original_filename: string | null;
  mime_type: string | null;
  byte_size: number | null;
  source_url: string | null;
  status: KnowledgeSourceRecord["status"];
  error_message: string | null;
  content_bytes: Buffer | Uint8Array | null;
  extracted_text: string | null;
  fetched_at: Date | string | null;
  version: number | null;
  checksum: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface VersionRow {
  id: string;
  source_id: string;
  version: number;
  checksum: string;
  extracted_text: string;
  fetched_at: Date | string | null;
  source_url: string | null;
  title: string;
  created_at: Date | string;
}

function fromRow(row: KnowledgeRow): KnowledgeSourceRecord {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    title: row.title,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    sourceUrl: row.source_url,
    status: row.status,
    errorMessage: row.error_message,
    contentBytes: row.content_bytes ? new Uint8Array(row.content_bytes) : null,
    extractedText: row.extracted_text,
    fetchedAt: row.fetched_at ? toIso(row.fetched_at) : null,
    version: row.version ?? 0,
    checksum: row.checksum,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function versionFromRow(row: VersionRow): KnowledgeSourceVersion {
  return {
    id: row.id,
    sourceId: row.source_id,
    version: row.version,
    checksum: row.checksum,
    extractedText: row.extracted_text,
    fetchedAt: row.fetched_at ? toIso(row.fetched_at) : null,
    sourceUrl: row.source_url,
    title: row.title,
    createdAt: toIso(row.created_at),
  };
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function copyContentBytes(bytes: Uint8Array | null): Buffer | null {
  if (!bytes) {
    return null;
  }
  return Buffer.from(bytes.slice());
}
