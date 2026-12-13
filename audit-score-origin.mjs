import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      id,
      home,
      away,
      raw->>'score' AS raw_score,
      jsonb_typeof(raw->'score') AS raw_score_type,
      jsonb_typeof(raw->'scoreData') AS score_data_type,
      raw->'scoreData' AS score_data
    FROM matches
    WHERE score LIKE '{%'
    ORDER BY updated_at DESC
    LIMIT 20
  `);

  for (const m of r.rows) {
    console.log(JSON.stringify(m));
  }

  const summary = await pool.query(`
    SELECT
      COUNT(*) FILTER (
        WHERE raw->'scoreData' IS NOT NULL
      ) AS has_score_data,
      COUNT(*) FILTER (
        WHERE jsonb_typeof(raw->'scoreData') = 'object'
      ) AS score_data_object,
      COUNT(*) FILTER (
        WHERE raw->>'score' IS NOT NULL
      ) AS has_raw_score
    FROM matches
    WHERE score LIKE '{%'
  `);

  console.log("\nÖZET:");
  console.table(summary.rows);

} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
