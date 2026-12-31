import type {
  KnowledgeIndexStatus,
  KnowledgeSourceKind,
} from "@conversation-assistant/shared";

export interface KnowledgeSourceRecord {
  id: string;
  userId: string;
  kind: KnowledgeSourceKind;
  title: string;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  sourceUrl: string | null;
  status: KnowledgeIndexStatus;
  errorMessage: string | null;
  contentBytes: Uint8Array | null;
  extractedText: string | null;
  fetchedAt: string | null;
  version: number;
  checksum: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeSourceVersion {
  id: string;
  sourceId: string;
  version: number;
  checksum: string;
  extractedText: string;
  fetchedAt: string | null;
  sourceUrl: string | null;
  title: string;
  createdAt: string;
}

export interface KnowledgeChunkRecord {
  sourceId: string;
  title: string;
  sourceUrl: string | null;
  version: number;
  text: string;
}

export interface KnowledgeHit {
  sourceId: string;
  title: string;
  url: string | null;
  excerpt: string;
}

export interface PublicKnowledgeSource {
  id: string;
  kind: KnowledgeSourceKind;
  title: string;
  originalFilename: string | null;
  mimeType: string | null;
  byteSize: number | null;
  sourceUrl: string | null;
  status: KnowledgeIndexStatus;
  errorMessage: string | null;
  fetchedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function toPublicSource(
  source: KnowledgeSourceRecord,
): PublicKnowledgeSource {
  return {
    id: source.id,
    kind: source.kind,
    title: source.title,
    originalFilename: source.originalFilename,
    mimeType: source.mimeType,
    byteSize: source.byteSize,
    sourceUrl: source.sourceUrl,
    status: source.status,
    errorMessage: source.errorMessage,
    fetchedAt: source.fetchedAt,
    version: source.version,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}
