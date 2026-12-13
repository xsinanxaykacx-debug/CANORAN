CREATE TABLE IF NOT EXISTS match_archive_points (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,
  captured_at TIMESTAMPTZ NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('prematch','live','finished')),
  match_minute INTEGER,
  score TEXT,
  signature TEXT NOT NULL,
  state JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS match_archive_points_match_time
  ON match_archive_points(match_id, captured_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS match_archive_points_time
  ON match_archive_points(captured_at DESC);
