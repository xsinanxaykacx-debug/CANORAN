import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(score_ht) AS iy,
      COUNT(score_ft) AS ms,
      COUNT(*) FILTER (WHERE status IN ('1','2')) AS live
    FROM matches
  `);

  console.table(r.rows);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await pool.end();
}

