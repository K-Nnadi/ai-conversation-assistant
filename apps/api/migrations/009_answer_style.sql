ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS answer_style TEXT NOT NULL DEFAULT 'talking_points';
