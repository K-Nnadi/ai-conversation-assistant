import { createHash } from "node:crypto";
import type { DataSource } from "typeorm";
import { persistUser, resolveUserId } from "../db/persist";
import type { EntityId } from "../db/ids";
import type {
  KnowledgeChunkRecord,
  KnowledgeSourceRecord,
  KnowledgeSourceVersion,
} from "./types";

export interface KnowledgeStore {
  list(userId: string): Promise<KnowledgeSourceRecord[]>;
  get(userId: string, id: EntityId): Promise<KnowledgeSourceRecord | null>;
  count(userId: string): Promise<number>;
  save(source: KnowledgeSourceRecord): Promise<KnowledgeSourceRecord>;
  delete(userId: string, id: EntityId): Promise<boolean>;
  replaceChunks(sourceId: EntityId, chunks: string[]): Promise<void>;
  listChunks(userId: string, sourceIds: EntityId[]): Promise<KnowledgeChunkRecord[]>;
  saveVersion(version: KnowledgeSourceVersion): Promise<KnowledgeSourceVersion>;
  latestVersion(sourceId: EntityId): Promise<KnowledgeSourceVersion | null>;
  getVersion(versionId: EntityId): Promise<KnowledgeSourceVersion | null>;
}

export function checksumText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export class MemoryKnowledgeStore implements KnowledgeStore {
  private nextSourceId = 1;
  private nextVersionId = 1;
  private readonly sources = new Map<EntityId, KnowledgeSourceRecord>();
  private readonly chunks = new Map<EntityId, string[]>();
  private readonly versions = new Map<EntityId, KnowledgeSourceVersion>();

  async list(userId: string): Promise<KnowledgeSourceRecord[]> {
    return [...this.sources.values()]
      .filter((source) => source.userId === userId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async get(userId: string, id: EntityId): Promise<KnowledgeSourceRecord | null> {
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

  async save(source: KnowledgeSourceRecord): Promise<KnowledgeSourceRecord> {
    const stored = {
      ...source,
      id: source.id > 0 ? source.id : this.nextSourceId++,
    };
    this.sources.set(stored.id, stored);
    return stored;
  }

  async delete(userId: string, id: EntityId): Promise<boolean> {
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

  async replaceChunks(sourceId: EntityId, chunks: string[]): Promise<void> {
    this.chunks.set(sourceId, [...chunks]);
  }

  async listChunks(
    userId: string,
    sourceIds: EntityId[],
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

  async saveVersion(
    version: KnowledgeSourceVersion,
  ): Promise<KnowledgeSourceVersion> {
    const stored = {
      ...version,
      id: version.id > 0 ? version.id : this.nextVersionId++,
    };
    this.versions.set(stored.id, stored);
    return stored;
  }

  async latestVersion(sourceId: EntityId): Promise<KnowledgeSourceVersion | null> {
    return (
      [...this.versions.values()]
        .filter((version) => version.sourceId === sourceId)
        .sort((left, right) => right.version - left.version)[0] ?? null
    );
  }

  async getVersion(versionId: EntityId): Promise<KnowledgeSourceVersion | null> {
    return this.versions.get(versionId) ?? null;
  }
}

export class PostgresKnowledgeStore implements KnowledgeStore {
  constructor(private readonly dataSource: DataSource) {}

  async list(userId: string): Promise<KnowledgeSourceRecord[]> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return [];
    }
    const rows = (await this.dataSource.query(
      `SELECT s.*, u.auth_subject
         FROM knowledge_sources s
         JOIN users u ON u.id = s.user_id
        WHERE s.user_id = $1 AND s.deleted_at IS NULL
        ORDER BY s.created_at DESC`,
      [userPk],
    )) as KnowledgeRow[];
    return rows.map(fromRow);
  }

  async get(userId: string, id: EntityId): Promise<KnowledgeSourceRecord | null> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return null;
    }
    const rows = (await this.dataSource.query(
      `SELECT s.*, u.auth_subject
         FROM knowledge_sources s
         JOIN users u ON u.id = s.user_id
        WHERE s.user_id = $1 AND s.id = $2 AND s.deleted_at IS NULL`,
      [userPk, id],
    )) as KnowledgeRow[];
    return rows[0] ? fromRow(rows[0]) : null;
  }

  async count(userId: string): Promise<number> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return 0;
    }
    const rows = (await this.dataSource.query(
      `SELECT COUNT(*)::int AS count
         FROM knowledge_sources
        WHERE user_id = $1 AND deleted_at IS NULL`,
      [userPk],
    )) as Array<{ count: number }>;
    return rows[0]?.count ?? 0;
  }

  async save(source: KnowledgeSourceRecord): Promise<KnowledgeSourceRecord> {
    const userPk = await persistUser(this.dataSource, source.userId, source.userId);
    if (source.id > 0) {
      await this.dataSource.query(
        `UPDATE knowledge_sources SET
            title = $3,
            status = $4,
            error_message = $5,
            content_bytes = $6,
            extracted_text = $7,
            mime_type = $8,
            byte_size = $9,
            fetched_at = $10,
            version = $11,
            checksum = $12,
            source_url = $13,
            updated_at = $14
          WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [
          source.id,
          userPk,
          source.title,
          source.status,
          source.errorMessage,
          source.contentBytes ? Buffer.from(source.contentBytes) : null,
          source.extractedText,
          source.mimeType,
          source.byteSize,
          source.fetchedAt,
          source.version,
          source.checksum,
          source.sourceUrl,
          source.updatedAt,
        ],
      );
      return source;
    }

    const rows = (await this.dataSource.query(
      `INSERT INTO knowledge_sources (
          user_id, kind, title, original_filename, mime_type, byte_size,
          source_url, status, error_message, content_bytes, extracted_text,
          fetched_at, version, checksum, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING id`,
      [
        userPk,
        source.kind,
        source.title,
        source.originalFilename,
        source.mimeType,
        source.byteSize,
        source.sourceUrl,
        source.status,
        source.errorMessage,
        source.contentBytes ? Buffer.from(source.contentBytes) : null,
        source.extractedText,
        source.fetchedAt,
        source.version,
        source.checksum,
        source.createdAt,
        source.updatedAt,
      ],
    )) as Array<{ id: number }>;
    return { ...source, id: Number(rows[0]?.id) };
  }

  async delete(userId: string, id: EntityId): Promise<boolean> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return false;
    }
    await this.dataSource.query(
      `UPDATE session_knowledge_sources
          SET deleted_at = NOW(), updated_at = NOW()
        WHERE source_id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const rows = (await this.dataSource.query(
      `UPDATE knowledge_sources
          SET deleted_at = NOW(), updated_at = NOW()
        WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL
        RETURNING id`,
      [userPk, id],
    )) as Array<{ id: number }>;
    return rows.length > 0;
  }

  async replaceChunks(sourceId: EntityId, chunks: string[]): Promise<void> {
    await this.dataSource.query(
      `UPDATE knowledge_chunks
          SET deleted_at = NOW(), updated_at = NOW()
        WHERE source_id = $1 AND deleted_at IS NULL`,
      [sourceId],
    );
    for (const [index, text] of chunks.entries()) {
      await this.dataSource.query(
        `INSERT INTO knowledge_chunks (source_id, chunk_index, text)
         VALUES ($1,$2,$3)`,
        [sourceId, index, text],
      );
    }
  }

  async listChunks(
    userId: string,
    sourceIds: EntityId[],
  ): Promise<KnowledgeChunkRecord[]> {
    if (sourceIds.length === 0) {
      return [];
    }
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return [];
    }
    const rows = (await this.dataSource.query(
      `SELECT c.text, s.id AS source_id, s.title, s.source_url, s.version
         FROM knowledge_chunks c
         JOIN knowledge_sources s ON s.id = c.source_id
        WHERE s.user_id = $1
          AND s.status = 'ready'
          AND s.deleted_at IS NULL
          AND c.deleted_at IS NULL
          AND s.id = ANY($2::int[])
        ORDER BY c.source_id, c.chunk_index`,
      [userPk, sourceIds],
    )) as Array<{
      text: string;
      source_id: number;
      title: string;
      source_url: string | null;
      version: number;
    }>;
    return rows.map((row) => ({
      sourceId: Number(row.source_id),
      title: row.title,
      sourceUrl: row.source_url,
      version: row.version,
      text: row.text,
    }));
  }

  async saveVersion(
    version: KnowledgeSourceVersion,
  ): Promise<KnowledgeSourceVersion> {
    const rows = (await this.dataSource.query(
      `INSERT INTO knowledge_source_versions (
          source_id, version, checksum, extracted_text, fetched_at,
          source_url, title, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (source_id, version) WHERE deleted_at IS NULL DO UPDATE SET
          checksum = EXCLUDED.checksum,
          extracted_text = EXCLUDED.extracted_text,
          fetched_at = EXCLUDED.fetched_at,
          source_url = EXCLUDED.source_url,
          title = EXCLUDED.title,
          updated_at = NOW()
        RETURNING id`,
      [
        version.sourceId,
        version.version,
        version.checksum,
        version.extractedText,
        version.fetchedAt,
        version.sourceUrl,
        version.title,
        version.createdAt,
      ],
    )) as Array<{ id: number }>;
    return { ...version, id: Number(rows[0]?.id) };
  }

  async latestVersion(sourceId: EntityId): Promise<KnowledgeSourceVersion | null> {
    const rows = (await this.dataSource.query(
      `SELECT * FROM knowledge_source_versions
        WHERE source_id = $1 AND deleted_at IS NULL
        ORDER BY version DESC
        LIMIT 1`,
      [sourceId],
    )) as VersionRow[];
    return rows[0] ? versionFromRow(rows[0]) : null;
  }

  async getVersion(versionId: EntityId): Promise<KnowledgeSourceVersion | null> {
    const rows = (await this.dataSource.query(
      `SELECT * FROM knowledge_source_versions WHERE id = $1 AND deleted_at IS NULL`,
      [versionId],
    )) as VersionRow[];
    return rows[0] ? versionFromRow(rows[0]) : null;
  }
}

interface KnowledgeRow {
  id: number;
  user_id: number;
  auth_subject: string;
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
  id: number;
  source_id: number;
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
    id: Number(row.id),
    userId: row.auth_subject,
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
    id: Number(row.id),
    sourceId: Number(row.source_id),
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
