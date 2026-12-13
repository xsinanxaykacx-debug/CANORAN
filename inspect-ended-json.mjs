import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT match_id, payload
    FROM events
    WHERE event_type = 'match_ended'
    ORDER BY collected_at DESC
    LIMIT 3
  `);

  for (const row of r.rows) {
    console.log("\nMAÇ:", row.match_id);
    console.log(JSON.stringify(row.payload, null, 2));
  }
} finally {
  await pool.end();
}
