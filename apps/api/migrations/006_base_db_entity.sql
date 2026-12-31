-- Convert every persisted table to the BaseDbEntity shape:
-- numeric incremental id, created_at, updated_at, deleted_at, metadata.

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT conname, conrelid::regclass AS tbl
      FROM pg_constraint
     WHERE contype = 'f'
       AND connamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', rec.tbl, rec.conname);
  END LOOP;
END $$;

-- users: keep the login subject, give the row a numeric id
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_subject TEXT;
UPDATE users SET auth_subject = id WHERE auth_subject IS NULL;
ALTER TABLE users ALTER COLUMN auth_subject SET NOT NULL;

ALTER TABLE users ADD COLUMN IF NOT EXISTS new_id SERIAL;
CREATE TEMP TABLE users_id_map AS
  SELECT id AS old_id, new_id FROM users;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_pkey;
ALTER TABLE users DROP COLUMN id;
ALTER TABLE users RENAME COLUMN new_id TO id;
ALTER TABLE users ADD PRIMARY KEY (id);
ALTER TABLE users ADD CONSTRAINT users_auth_subject_key UNIQUE (auth_subject);

ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS metadata JSONB;
UPDATE users
   SET metadata = jsonb_build_object(
     'source', 'auth',
     'providers', jsonb_build_object('auth', jsonb_build_object('externalId', auth_subject))
   )
 WHERE metadata IS NULL;

-- sessions
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS new_id SERIAL;
CREATE TEMP TABLE sessions_id_map AS
  SELECT id AS old_id, new_id FROM sessions;

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS new_user_id INTEGER;
UPDATE sessions s
   SET new_user_id = m.new_id
  FROM users_id_map m
 WHERE m.old_id = s.user_id;

ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_pkey;
ALTER TABLE sessions DROP COLUMN id;
ALTER TABLE sessions DROP COLUMN user_id;
ALTER TABLE sessions RENAME COLUMN new_id TO id;
ALTER TABLE sessions RENAME COLUMN new_user_id TO user_id;
ALTER TABLE sessions ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE sessions ADD PRIMARY KEY (id);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS metadata JSONB;

-- session_events
ALTER TABLE session_events ADD COLUMN IF NOT EXISTS new_id SERIAL;
ALTER TABLE session_events ADD COLUMN IF NOT EXISTS new_session_id INTEGER;
UPDATE session_events e
   SET new_session_id = m.new_id
  FROM sessions_id_map m
 WHERE m.old_id = e.session_id;
ALTER TABLE session_events DROP CONSTRAINT IF EXISTS session_events_pkey;
ALTER TABLE session_events DROP COLUMN id;
ALTER TABLE session_events DROP COLUMN session_id;
ALTER TABLE session_events RENAME COLUMN new_id TO id;
ALTER TABLE session_events RENAME COLUMN new_session_id TO session_id;
ALTER TABLE session_events ALTER COLUMN session_id SET NOT NULL;
ALTER TABLE session_events ADD PRIMARY KEY (id);
ALTER TABLE session_events ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE session_events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE session_events ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE session_events ADD COLUMN IF NOT EXISTS metadata JSONB;

-- transcript_segments
ALTER TABLE transcript_segments ADD COLUMN IF NOT EXISTS new_id SERIAL;
ALTER TABLE transcript_segments ADD COLUMN IF NOT EXISTS new_session_id INTEGER;
UPDATE transcript_segments t
   SET new_session_id = m.new_id
  FROM sessions_id_map m
 WHERE m.old_id = t.session_id;
ALTER TABLE transcript_segments DROP CONSTRAINT IF EXISTS transcript_segments_pkey;
ALTER TABLE transcript_segments DROP COLUMN id;
ALTER TABLE transcript_segments DROP COLUMN session_id;
ALTER TABLE transcript_segments RENAME COLUMN new_id TO id;
ALTER TABLE transcript_segments RENAME COLUMN new_session_id TO session_id;
ALTER TABLE transcript_segments ALTER COLUMN session_id SET NOT NULL;
ALTER TABLE transcript_segments ADD PRIMARY KEY (id);
ALTER TABLE transcript_segments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE transcript_segments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE transcript_segments ADD COLUMN IF NOT EXISTS metadata JSONB;

-- usage_records
ALTER TABLE usage_records DROP CONSTRAINT IF EXISTS usage_records_session_id_key;
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS new_id SERIAL;
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS new_session_id INTEGER;
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS new_user_id INTEGER;
UPDATE usage_records u
   SET new_session_id = m.new_id
  FROM sessions_id_map m
 WHERE m.old_id = u.session_id;
UPDATE usage_records u
   SET new_user_id = m.new_id
  FROM users_id_map m
 WHERE u.user_id IS NOT NULL AND m.old_id = u.user_id;
ALTER TABLE usage_records DROP CONSTRAINT IF EXISTS usage_records_pkey;
ALTER TABLE usage_records DROP COLUMN id;
ALTER TABLE usage_records DROP COLUMN session_id;
ALTER TABLE usage_records DROP COLUMN IF EXISTS user_id;
ALTER TABLE usage_records RENAME COLUMN new_id TO id;
ALTER TABLE usage_records RENAME COLUMN new_session_id TO session_id;
ALTER TABLE usage_records RENAME COLUMN new_user_id TO user_id;
ALTER TABLE usage_records ALTER COLUMN session_id SET NOT NULL;
ALTER TABLE usage_records ADD PRIMARY KEY (id);
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS metadata JSONB;

-- knowledge_sources
ALTER TABLE knowledge_sources ADD COLUMN IF NOT EXISTS new_id SERIAL;
CREATE TEMP TABLE knowledge_sources_id_map AS
  SELECT id AS old_id, new_id FROM knowledge_sources;
ALTER TABLE knowledge_sources ADD COLUMN IF NOT EXISTS new_user_id INTEGER;
UPDATE knowledge_sources s
   SET new_user_id = m.new_id
  FROM users_id_map m
 WHERE m.old_id = s.user_id;
ALTER TABLE knowledge_sources DROP CONSTRAINT IF EXISTS knowledge_sources_pkey;
ALTER TABLE knowledge_sources DROP COLUMN id;
ALTER TABLE knowledge_sources DROP COLUMN user_id;
ALTER TABLE knowledge_sources RENAME COLUMN new_id TO id;
ALTER TABLE knowledge_sources RENAME COLUMN new_user_id TO user_id;
ALTER TABLE knowledge_sources ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE knowledge_sources ADD PRIMARY KEY (id);
ALTER TABLE knowledge_sources ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE knowledge_sources ADD COLUMN IF NOT EXISTS metadata JSONB;

-- knowledge_chunks
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS new_id SERIAL;
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS new_source_id INTEGER;
UPDATE knowledge_chunks c
   SET new_source_id = m.new_id
  FROM knowledge_sources_id_map m
 WHERE m.old_id = c.source_id;
ALTER TABLE knowledge_chunks DROP CONSTRAINT IF EXISTS knowledge_chunks_pkey;
ALTER TABLE knowledge_chunks DROP COLUMN id;
ALTER TABLE knowledge_chunks DROP COLUMN source_id;
ALTER TABLE knowledge_chunks RENAME COLUMN new_id TO id;
ALTER TABLE knowledge_chunks RENAME COLUMN new_source_id TO source_id;
ALTER TABLE knowledge_chunks ALTER COLUMN source_id SET NOT NULL;
ALTER TABLE knowledge_chunks ADD PRIMARY KEY (id);
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS metadata JSONB;

-- knowledge_source_versions
ALTER TABLE knowledge_source_versions ADD COLUMN IF NOT EXISTS new_id SERIAL;
CREATE TEMP TABLE knowledge_source_versions_id_map AS
  SELECT id AS old_id, new_id FROM knowledge_source_versions;
ALTER TABLE knowledge_source_versions ADD COLUMN IF NOT EXISTS new_source_id INTEGER;
UPDATE knowledge_source_versions v
   SET new_source_id = m.new_id
  FROM knowledge_sources_id_map m
 WHERE m.old_id = v.source_id;
ALTER TABLE knowledge_source_versions DROP CONSTRAINT IF EXISTS knowledge_source_versions_pkey;
ALTER TABLE knowledge_source_versions DROP COLUMN id;
ALTER TABLE knowledge_source_versions DROP COLUMN source_id;
ALTER TABLE knowledge_source_versions RENAME COLUMN new_id TO id;
ALTER TABLE knowledge_source_versions RENAME COLUMN new_source_id TO source_id;
ALTER TABLE knowledge_source_versions ALTER COLUMN source_id SET NOT NULL;
ALTER TABLE knowledge_source_versions ADD PRIMARY KEY (id);
ALTER TABLE knowledge_source_versions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE knowledge_source_versions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE knowledge_source_versions ADD COLUMN IF NOT EXISTS metadata JSONB;

-- session_knowledge_sources
ALTER TABLE session_knowledge_sources DROP CONSTRAINT IF EXISTS session_knowledge_sources_pkey;
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS id SERIAL;
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS new_session_id INTEGER;
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS new_source_id INTEGER;
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS new_version_id INTEGER;
UPDATE session_knowledge_sources sk
   SET new_session_id = m.new_id
  FROM sessions_id_map m
 WHERE m.old_id = sk.session_id;
UPDATE session_knowledge_sources sk
   SET new_source_id = m.new_id
  FROM knowledge_sources_id_map m
 WHERE m.old_id = sk.source_id;
UPDATE session_knowledge_sources sk
   SET new_version_id = m.new_id
  FROM knowledge_source_versions_id_map m
 WHERE sk.version_id IS NOT NULL AND m.old_id = sk.version_id;
ALTER TABLE session_knowledge_sources DROP COLUMN session_id;
ALTER TABLE session_knowledge_sources DROP COLUMN source_id;
ALTER TABLE session_knowledge_sources DROP COLUMN IF EXISTS version_id;
ALTER TABLE session_knowledge_sources RENAME COLUMN new_session_id TO session_id;
ALTER TABLE session_knowledge_sources RENAME COLUMN new_source_id TO source_id;
ALTER TABLE session_knowledge_sources RENAME COLUMN new_version_id TO version_id;
ALTER TABLE session_knowledge_sources ALTER COLUMN session_id SET NOT NULL;
ALTER TABLE session_knowledge_sources ALTER COLUMN source_id SET NOT NULL;
ALTER TABLE session_knowledge_sources ADD PRIMARY KEY (id);
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE session_knowledge_sources ADD COLUMN IF NOT EXISTS metadata JSONB;

-- translations
ALTER TABLE translations ADD COLUMN IF NOT EXISTS new_id SERIAL;
ALTER TABLE translations ADD COLUMN IF NOT EXISTS new_session_id INTEGER;
UPDATE translations t
   SET new_session_id = m.new_id
  FROM sessions_id_map m
 WHERE m.old_id = t.session_id;
ALTER TABLE translations DROP CONSTRAINT IF EXISTS translations_pkey;
ALTER TABLE translations DROP COLUMN id;
ALTER TABLE translations DROP COLUMN session_id;
ALTER TABLE translations RENAME COLUMN new_id TO id;
ALTER TABLE translations RENAME COLUMN new_session_id TO session_id;
ALTER TABLE translations ALTER COLUMN session_id SET NOT NULL;
ALTER TABLE translations ADD PRIMARY KEY (id);
ALTER TABLE translations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE translations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE translations ADD COLUMN IF NOT EXISTS metadata JSONB;

-- session_recordings
ALTER TABLE session_recordings DROP CONSTRAINT IF EXISTS session_recordings_pkey;
ALTER TABLE session_recordings ADD COLUMN IF NOT EXISTS id SERIAL PRIMARY KEY;
ALTER TABLE session_recordings ADD COLUMN IF NOT EXISTS new_session_id INTEGER;
UPDATE session_recordings r
   SET new_session_id = m.new_id
  FROM sessions_id_map m
 WHERE m.old_id = r.session_id;
ALTER TABLE session_recordings DROP COLUMN session_id;
ALTER TABLE session_recordings RENAME COLUMN new_session_id TO session_id;
ALTER TABLE session_recordings ALTER COLUMN session_id SET NOT NULL;
ALTER TABLE session_recordings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE session_recordings ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE session_recordings ADD COLUMN IF NOT EXISTS metadata JSONB;

-- entitlements
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_pkey;
ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS id SERIAL PRIMARY KEY;
ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS new_user_id INTEGER;
UPDATE entitlements e
   SET new_user_id = m.new_id
  FROM users_id_map m
 WHERE m.old_id = e.user_id;
ALTER TABLE entitlements DROP COLUMN user_id;
ALTER TABLE entitlements RENAME COLUMN new_user_id TO user_id;
ALTER TABLE entitlements ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS metadata JSONB;

-- billing_events: Stripe event id stays unique, row id becomes numeric
ALTER TABLE billing_events ADD COLUMN IF NOT EXISTS stripe_event_id TEXT;
UPDATE billing_events SET stripe_event_id = id WHERE stripe_event_id IS NULL;
ALTER TABLE billing_events ALTER COLUMN stripe_event_id SET NOT NULL;
ALTER TABLE billing_events ADD COLUMN IF NOT EXISTS new_id SERIAL;
ALTER TABLE billing_events DROP CONSTRAINT IF EXISTS billing_events_pkey;
ALTER TABLE billing_events DROP COLUMN id;
ALTER TABLE billing_events RENAME COLUMN new_id TO id;
ALTER TABLE billing_events ADD PRIMARY KEY (id);
ALTER TABLE billing_events ADD CONSTRAINT billing_events_stripe_event_id_key UNIQUE (stripe_event_id);
ALTER TABLE billing_events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE billing_events ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE billing_events ADD COLUMN IF NOT EXISTS metadata JSONB;
UPDATE billing_events
   SET metadata = jsonb_build_object(
     'source', 'stripe',
     'providers', jsonb_build_object('stripe', jsonb_build_object('externalId', stripe_event_id))
   )
 WHERE metadata IS NULL;

-- sessions.knowledge_source_ids stored old text ids; rewrite to numeric ids
UPDATE sessions s
   SET knowledge_source_ids = COALESCE((
     SELECT jsonb_agg(m.new_id)
       FROM jsonb_array_elements_text(COALESCE(s.knowledge_source_ids, '[]'::jsonb)) AS old_id
       JOIN knowledge_sources_id_map m ON m.old_id = old_id
   ), '[]'::jsonb);

-- restore foreign keys and uniqueness
ALTER TABLE sessions
  ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE session_events
  ADD CONSTRAINT session_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE transcript_segments
  ADD CONSTRAINT transcript_segments_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE usage_records
  ADD CONSTRAINT usage_records_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE knowledge_sources
  ADD CONSTRAINT knowledge_sources_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE knowledge_chunks
  ADD CONSTRAINT knowledge_chunks_source_id_fkey FOREIGN KEY (source_id) REFERENCES knowledge_sources(id) ON DELETE CASCADE;
ALTER TABLE knowledge_source_versions
  ADD CONSTRAINT knowledge_source_versions_source_id_fkey FOREIGN KEY (source_id) REFERENCES knowledge_sources(id) ON DELETE CASCADE;
ALTER TABLE session_knowledge_sources
  ADD CONSTRAINT session_knowledge_sources_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE session_knowledge_sources
  ADD CONSTRAINT session_knowledge_sources_source_id_fkey FOREIGN KEY (source_id) REFERENCES knowledge_sources(id);
ALTER TABLE session_knowledge_sources
  ADD CONSTRAINT session_knowledge_sources_version_id_fkey FOREIGN KEY (version_id) REFERENCES knowledge_source_versions(id);
ALTER TABLE translations
  ADD CONSTRAINT translations_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE session_recordings
  ADD CONSTRAINT session_recordings_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE entitlements
  ADD CONSTRAINT entitlements_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE usage_records
  ADD CONSTRAINT usage_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);

CREATE UNIQUE INDEX IF NOT EXISTS usage_records_session_id_live
  ON usage_records(session_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS session_recordings_session_id_live
  ON session_recordings(session_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS entitlements_user_id_live
  ON entitlements(user_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS session_knowledge_sources_pair_live
  ON session_knowledge_sources(session_id, source_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_chunks_source_index_live
  ON knowledge_chunks(source_id, chunk_index) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_source_versions_source_version_live
  ON knowledge_source_versions(source_id, version) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS session_events_event_id_live
  ON session_events(event_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS session_events_session_seq_live
  ON session_events(session_id, sequence) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_auth_subject ON users(auth_subject);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_session_events_session_seq ON session_events(session_id, sequence);
CREATE INDEX IF NOT EXISTS idx_knowledge_sources_user_id ON knowledge_sources(user_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_source_id ON knowledge_chunks(source_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_history ON sessions(user_id, retain_history, ended_at);
CREATE INDEX IF NOT EXISTS idx_translations_session_id ON translations(session_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_lifecycle ON sessions(user_id, lifecycle, created_at);
CREATE INDEX IF NOT EXISTS idx_knowledge_source_versions_source_id ON knowledge_source_versions(source_id);
CREATE INDEX IF NOT EXISTS idx_usage_records_user_id ON usage_records(user_id);
