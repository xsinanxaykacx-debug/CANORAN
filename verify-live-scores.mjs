import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      id,
      home,
      away,
      status,
      minute,
      score,
      updated_at,
      NOW() - updated_at AS score_age
    FROM matches
    WHERE status = '1'
    ORDER BY updated_at DESC
  `);

  console.log("CANLI MAÇLAR:", r.rowCount);
  console.table(r.rows);
} finally {
  await pool.end();
}
