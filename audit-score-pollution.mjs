import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (
        WHERE score IS NULL
      ) AS empty_score,
      COUNT(*) FILTER (
        WHERE score ~ '^\\d{1,2}-\\d{1,2}$'
      ) AS normal_score,
      COUNT(*) FILTER (
        WHERE score LIKE '{%'
      ) AS json_text_score,
      COUNT(*) FILTER (
        WHERE score IS NOT NULL
          AND score !~ '^\\d{1,2}-\\d{1,2}$'
          AND score NOT LIKE '{%'
      ) AS other_score
    FROM matches
  `);

  console.table(r.rows);

  const samples = await pool.query(`
    SELECT id, home, away, status, minute, score,
           raw->'sourceScore'->>'provider' AS provider,
           raw->'sourceScore'->>'s' AS source_status
    FROM matches
    WHERE score LIKE '{%'
    ORDER BY updated_at DESC
    LIMIT 10
  `);

  console.log("\nJSON BİÇİMLİ SKOR KAYITLARI:");
  console.table(samples.rows);

} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
