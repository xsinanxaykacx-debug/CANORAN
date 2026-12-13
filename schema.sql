CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  bri BIGINT,
  home TEXT,
  away TEXT,
  competition TEXT,
  status TEXT,
  minute INTEGER,
  score TEXT,
  score_ht TEXT,
  score_ft TEXT,
  opening_odds JSONB,
  closing_odds JSONB,
  prematch_opened_at TIMESTAMPTZ,
  prematch_closed_at TIMESTAMPTZ,
  live_started_at TIMESTAMPTZ,
  starts_at TIMESTAMPTZ,
  odds JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prematch_odds (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,
  captured_at TIMESTAMPTZ NOT NULL,
  odds JSONB NOT NULL DEFAULT '{}'::jsonb,
  signature TEXT NOT NULL,
  source_point_id BIGINT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS prematch_odds_match_time
  ON prematch_odds(match_id, captured_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS prematch_odds_time
  ON prematch_odds(captured_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS matches_bri_unique ON matches(bri) WHERE bri IS NOT NULL;

CREATE TABLE IF NOT EXISTS odds_snapshots (
  key TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,
  captured_at TIMESTAMPTZ NOT NULL,
  odds JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS odds_snapshots_match_time ON odds_snapshots(match_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,
  bri BIGINT,
  event_type TEXT,
  minute INTEGER,
  period INTEGER,
  provider TEXT,
  collected_at TIMESTAMPTZ,
  first_collected_at TIMESTAMPTZ,
  last_collected_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS events_match_time ON events(match_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS event_versions (
  key TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,
  collected_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS event_versions_event_time ON event_versions(event_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS polls (
  id BIGSERIAL PRIMARY KEY,
  import_key TEXT UNIQUE,
  poll_type TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS polls_completed_at ON polls(completed_at DESC);

CREATE TABLE IF NOT EXISTS migration_errors (
  id BIGSERIAL PRIMARY KEY,
  source_store TEXT NOT NULL,
  source_key TEXT,
  reason TEXT NOT NULL,
  source_record JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT
);
ALTER TABLE migration_errors ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE migration_errors ADD COLUMN IF NOT EXISTS resolution_note TEXT;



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
CREATE INDEX IF NOT EXISTS match_archive_points_match_time ON match_archive_points(match_id,captured_at ASC,id ASC);
CREATE INDEX IF NOT EXISTS match_archive_points_time ON match_archive_points(captured_at DESC);
