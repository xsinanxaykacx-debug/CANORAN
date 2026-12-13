import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (
        WHERE score ~ '^[0-9]{1,2}-[0-9]{1,2}$'
      ) AS valid_scores,
      COUNT(*) FILTER (
        WHERE score ~ '^\\s*\\{'
      ) AS json_scores,
      COUNT(*) FILTER (
        WHERE score IS NULL
      ) AS empty_scores
    FROM matches
  `);

  console.table(r.rows);

  const samples = await pool.query(`
    SELECT id, home, away, status, minute, score, updated_at
    FROM matches
    WHERE score IS NOT NULL
    ORDER BY updated_at DESC
    LIMIT 15
  `);

  console.log("SON SKOR KAYITLARI:");
  console.table(samples.rows);
} finally {
  await pool.end();
}
