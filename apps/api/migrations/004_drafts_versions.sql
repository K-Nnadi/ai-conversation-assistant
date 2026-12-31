ALTER TABLE sessions
  ALTER COLUMN capture_consent DROP NOT NULL;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS lifecycle TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS reading_language TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS answer_language TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS translation_mode TEXT NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS duration_ms INTEGER,
  ADD COLUMN IF NOT EXISTS follow_ups JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS proceed_without_failed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS proceed_without_context BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS audio_device_id TEXT;

ALTER TABLE knowledge_sources
  ADD COLUMN IF NOT EXISTS fetched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS checksum TEXT;

CREATE TABLE IF NOT EXISTS knowledge_source_versions (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  extracted_text TEXT NOT NULL,
  fetched_at TIMESTAMPTZ,
  source_url TEXT,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, version)
);

ALTER TABLE session_knowledge_sources
  ADD COLUMN IF NOT EXISTS version_id TEXT REFERENCES knowledge_source_versions(id);

CREATE INDEX IF NOT EXISTS idx_sessions_user_lifecycle ON sessions(user_id, lifecycle, created_at);
CREATE INDEX IF NOT EXISTS idx_knowledge_source_versions_source_id ON knowledge_source_versions(source_id);
