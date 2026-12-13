import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (
        WHERE score IS NOT NULL
          AND btrim(score) LIKE '{%'
      ) AS json_like,
      COUNT(*) FILTER (
        WHERE score IS NOT NULL
          AND btrim(score) ~ '^\\{.*\\}$'
      ) AS json_object_like,
      COUNT(*) FILTER (
        WHERE score IS NOT NULL
          AND score ~ '^[0-9]{1,2}-[0-9]{1,2}$'
      ) AS normal_score
    FROM matches
  `);

  console.table(r.rows);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
