import { pool } from "../src/db/pool.js";

const sql = `
CREATE OR REPLACE FUNCTION refresh_match_scores(p_match_id text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_ht text;
  v_ft text;
BEGIN
  SELECT score INTO v_ft
  FROM (
    SELECT canli_score_pair(payload->'result') AS score, collected_at
    FROM events
    WHERE match_id = p_match_id
      AND lower(replace(event_type, '-', '_')) IN ('match_ended', 'matchended')

    UNION ALL

    SELECT COALESCE(
      canli_score_pair(payload->'periodscore'),
      canli_score_pair(payload->'result'),
      canli_score_pair(payload->'score')
    ), collected_at
    FROM events
    WHERE match_id = p_match_id
      AND lower(event_type) = 'periodscore'
      AND lower(trim(COALESCE(
        payload->>'name',
        payload->>'event_name',
        payload->>'label',
        ''
      ))) IN ('maç sonucu', 'mac sonucu', 'full time', 'ft')
  ) q
  WHERE score IS NOT NULL
  ORDER BY collected_at DESC
  LIMIT 1;

  SELECT COALESCE(
    canli_score_pair(payload->'periodscore'),
    canli_score_pair(payload->'result'),
    canli_score_pair(payload->'score')
  )
  INTO v_ht
  FROM events
  WHERE match_id = p_match_id
    AND lower(event_type) = 'periodscore'
    AND lower(trim(COALESCE(
      payload->>'name',
      payload->>'event_name',
      payload->>'label',
      ''
    ))) IN ('1. devre', '1.devre', 'first half', '1st half')
    AND COALESCE(
      canli_score_pair(payload->'periodscore'),
      canli_score_pair(payload->'result'),
      canli_score_pair(payload->'score')
    ) IS NOT NULL
  ORDER BY collected_at DESC
  LIMIT 1;

  UPDATE matches
  SET score_ht = v_ht,
      score_ft = v_ft,
      updated_at = NOW()
  WHERE id = p_match_id
    AND (score_ht IS DISTINCT FROM v_ht OR score_ft IS DISTINCT FROM v_ft);
END;
$$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT match_id FROM events WHERE match_id IS NOT NULL
  LOOP
    PERFORM refresh_match_scores(r.match_id);
  END LOOP;
END;
$$;
`;

try {
  await pool.query(sql);

  const result = await pool.query(`
    SELECT id, home, away, minute, score, score_ht, score_ft
    FROM matches
    WHERE id IN ('3400474', '3468940')
    ORDER BY id
  `);

  console.log("--- DÜZELTME SONRASI CANLI MAÇLAR ---");
  console.table(result.rows);

  const counts = await pool.query(`
    SELECT COUNT(*) AS total,
           COUNT(score_ht) AS with_ht,
           COUNT(score_ft) AS with_ft
    FROM matches
  `);

  console.log("--- GENEL DURUM ---");
  console.table(counts.rows);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
