import { pool } from "../src/db/pool.js";

const sql = `
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS score_ht text,
  ADD COLUMN IF NOT EXISTS score_ft text;

CREATE OR REPLACE FUNCTION canli_score_pair(j jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  h text;
  a text;
BEGIN
  IF j IS NULL OR jsonb_typeof(j) <> 'object' THEN
    RETURN NULL;
  END IF;

  h := COALESCE(j->>'home', j->>'h', j->>'homeScore');
  a := COALESCE(j->>'away', j->>'a', j->>'awayScore');

  IF h IS NULL OR a IS NULL THEN
    RETURN NULL;
  END IF;

  IF h !~ '^\\d{1,2}$' OR a !~ '^\\d{1,2}$' THEN
    RETURN NULL;
  END IF;

  RETURN h || '-' || a;
END;
$$;

CREATE OR REPLACE FUNCTION refresh_match_scores(p_match_id text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_ht text;
  v_ft text;
BEGIN
  -- MS: önce match_ended, yoksa periodscore / Maç Sonucu
  SELECT score INTO v_ft
  FROM (
    SELECT
      canli_score_pair(payload->'result') AS score,
      collected_at
    FROM events
    WHERE match_id = p_match_id
      AND lower(replace(event_type, '-', '_')) IN ('match_ended', 'matchended')

    UNION ALL

    SELECT
      COALESCE(
        canli_score_pair(payload->'periodscore'),
        canli_score_pair(payload->'result'),
        canli_score_pair(payload->'score')
      ) AS score,
      collected_at
    FROM events
    WHERE match_id = p_match_id
      AND lower(event_type) = 'periodscore'
      AND lower(trim(COALESCE(
        payload->>'name',
        payload->>'event_name',
        payload->>'label',
        ''
      ))) IN ('maç sonucu', 'mac sonucu', 'full time', 'ft')
  ) candidates
  WHERE score IS NOT NULL
  ORDER BY collected_at DESC
  LIMIT 1;

  -- İY: yalnızca 1. Devre periodscore kaydı
  SELECT
    COALESCE(
      canli_score_pair(payload->'periodscore'),
      canli_score_pair(payload->'result'),
      canli_score_pair(payload->'score')
    )
  INTO v_ht
  FROM events
  WHERE match_id = p_match_id
    AND lower(event_type) = 'periodscore'
    AND (
      lower(trim(COALESCE(
        payload->>'name',
        payload->>'event_name',
        payload->>'label',
        ''
      ))) IN ('1. devre', '1.devre', 'first half', '1st half')
      OR payload->>'periodnumber' = '1'
    )
    AND COALESCE(
      canli_score_pair(payload->'periodscore'),
      canli_score_pair(payload->'result'),
      canli_score_pair(payload->'score')
    ) IS NOT NULL
  ORDER BY collected_at DESC
  LIMIT 1;

  UPDATE matches
  SET
    score_ht = COALESCE(v_ht, score_ht),
    score_ft = COALESCE(v_ft, score_ft),
    updated_at = NOW()
  WHERE id = p_match_id
    AND (
      (v_ht IS NOT NULL AND score_ht IS DISTINCT FROM v_ht)
      OR
      (v_ft IS NOT NULL AND score_ft IS DISTINCT FROM v_ft)
    );
END;
$$;

CREATE OR REPLACE FUNCTION trg_sync_match_scores()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM refresh_match_scores(NEW.match_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_match_scores_after_event ON events;

CREATE TRIGGER sync_match_scores_after_event
AFTER INSERT OR UPDATE ON events
FOR EACH ROW
WHEN (NEW.match_id IS NOT NULL)
EXECUTE FUNCTION trg_sync_match_scores();

-- Mevcut bütün maçların skorlarını olaylardan doldur.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT match_id
    FROM events
    WHERE match_id IS NOT NULL
  LOOP
    PERFORM refresh_match_scores(r.match_id);
  END LOOP;
END;
$$;
`;

try {
  console.log("Skor alanları ve otomatik kayıt sistemi kuruluyor...");
  await pool.query(sql);

  const result = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(score_ht) AS with_ht,
      COUNT(score_ft) AS with_ft
    FROM matches
  `);

  console.log("\n--- SKOR KAYIT SONUCU ---");
  console.table(result.rows);

  const sample = await pool.query(`
    SELECT id, home, away, score, score_ht, score_ft
    FROM matches
    WHERE score_ht IS NOT NULL OR score_ft IS NOT NULL
    ORDER BY updated_at DESC
    LIMIT 15
  `);

  console.log("\n--- ÖRNEK KAYITLAR ---");
  console.table(sample.rows);

  console.log("\nKURULUM TAMAMLANDI.");
} catch (error) {
  console.error("KURULUM HATASI:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
