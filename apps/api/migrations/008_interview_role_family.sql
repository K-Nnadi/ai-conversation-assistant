ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS interview_role_family TEXT NOT NULL DEFAULT '';
