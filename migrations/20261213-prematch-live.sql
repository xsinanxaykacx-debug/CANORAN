BEGIN;

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS opening_odds JSONB,
  ADD COLUMN IF NOT EXISTS closing_odds JSONB,
  ADD COLUMN IF NOT EXISTS prematch_opened_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS prematch_closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS live_started_at TIMESTAMPTZ;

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

-- Eski maç önü noktalarını yeni tabloya aktar.
-- source_point_id UNIQUE sayesinde geçiş tekrar çalıştırılabilir.
INSERT INTO prematch_odds
  (match_id, captured_at, odds, signature, source_point_id)
SELECT
  p.match_id,
  p.captured_at,
  p.state->'odds',
  p.signature,
  p.id
FROM match_archive_points p
WHERE p.phase = 'prematch'
  AND jsonb_typeof(p.state->'odds') = 'object'
  AND p.state->'odds' <> '{}'::jsonb
ON CONFLICT (source_point_id) DO NOTHING;

-- İlk geçerli maç önü oranını açılış oranı olarak aktar.
WITH first_odds AS (
  SELECT DISTINCT ON (match_id)
    match_id, captured_at, odds
  FROM prematch_odds
  ORDER BY match_id, captured_at ASC, id ASC
)
UPDATE matches m
SET
  opening_odds = f.odds,
  prematch_opened_at = f.captured_at
FROM first_odds f
WHERE m.id = f.match_id
  AND m.opening_odds IS NULL;

-- Son mevcut maç önü oranını geçici kapanış adayı olarak aktar.
-- Maç gerçekten canlıya geçtiğinde yeni kod bu alanı kesinleştirecek.
WITH last_odds AS (
  SELECT DISTINCT ON (match_id)
    match_id, captured_at, odds
  FROM prematch_odds
  ORDER BY match_id, captured_at DESC, id DESC
)
UPDATE matches m
SET
  closing_odds = l.odds,
  prematch_closed_at = l.captured_at
FROM last_odds l
WHERE m.id = l.match_id
  AND m.closing_odds IS NULL;

-- Eski canlı maçların ilk canlıya geçiş zamanını aktar.
WITH first_live AS (
  SELECT DISTINCT ON (match_id)
    match_id,
    captured_at
  FROM match_archive_points
  WHERE phase = 'live'
  ORDER BY match_id, captured_at ASC, id ASC
)
UPDATE matches m
SET live_started_at = f.captured_at
FROM first_live f
WHERE m.id = f.match_id
  AND m.live_started_at IS NULL;

COMMIT;
