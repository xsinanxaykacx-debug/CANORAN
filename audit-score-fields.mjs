import { pool } from "../src/db/pool.js";

try {
  console.log("\n========== MATCH RAW SKOR ALANLARI ==========");

  const raw = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE raw ? 'scoreHome') AS has_score_home,
      COUNT(*) FILTER (WHERE raw ? 'scoreAway') AS has_score_away,
      COUNT(*) FILTER (WHERE raw ? 'scoreData') AS has_score_data,
      COUNT(*) FILTER (WHERE raw ? 'statusCode') AS has_status_code
    FROM matches
  `);
  console.table(raw.rows);

  const samples = await pool.query(`
    SELECT
      id, home, away, status, minute, score,
      raw->>'scoreHome' AS score_home,
      raw->>'scoreAway' AS score_away,
      raw->>'statusCode' AS status_code,
      raw->>'sportId' AS sport_id
    FROM matches
    WHERE raw ? 'scoreHome'
       OR raw ? 'scoreAway'
    LIMIT 25
  `);

  console.log("\nSKOR ALANI ÖRNEKLERİ:");
  console.table(samples.rows);

  console.log("\n========== EVENT TYPE SAYIMI ==========");

  const types = await pool.query(`
    SELECT
      event_type,
      COUNT(*) AS records,
      COUNT(DISTINCT match_id) AS matches
    FROM events
    GROUP BY event_type
    ORDER BY records DESC
    LIMIT 100
  `);
  console.table(types.rows);

  console.log("\n========== SKORLA İLGİLİ EVENTLER ==========");

  const relevant = await pool.query(`
    SELECT
      event_type,
      COUNT(*) AS records,
      COUNT(DISTINCT match_id) AS matches,
      MIN(minute) AS first_minute,
      MAX(minute) AS last_minute
    FROM events
    WHERE
      event_type ILIKE ANY(ARRAY[
        '%goal%', '%score%', '%half%', '%period%',
        '%match_end%', '%fulltime%', '%kickoff%'
      ])
      OR payload->>'name' ILIKE ANY(ARRAY[
        '%gol%', '%goal%', '%devre%', '%half%',
        '%maç sonu%', '%full time%', '%penalt%'
      ])
    GROUP BY event_type
    ORDER BY records DESC
  `);
  console.table(relevant.rows);

  console.log("\n========== SKOR EVENT ÖRNEKLERİ ==========");

  const eventSamples = await pool.query(`
    SELECT
      match_id,
      event_type,
      minute,
      period,
      provider,
      payload
    FROM events
    WHERE
      event_type ILIKE ANY(ARRAY[
        '%goal%', '%score%', '%half%', '%period%',
        '%match_end%', '%fulltime%'
      ])
      OR payload->>'name' ILIKE ANY(ARRAY[
        '%gol%', '%goal%', '%devre%', '%half%',
        '%maç sonu%', '%full time%'
      ])
    ORDER BY collected_at DESC
    LIMIT 20
  `);

  for (const row of eventSamples.rows) {
    console.dir(row, { depth: 5 });
  }

} catch (e) {
  console.error("ANALİZ HATASI:", e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
