import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      e.match_id,
      m.home,
      m.away,
      m.status,
      m.score,
      m.score_ft,
      e.minute,
      e.period,
      e.payload,
      e.collected_at
    FROM events e
    LEFT JOIN matches m ON m.id = e.match_id
    WHERE e.event_type = 'match_ended'
    ORDER BY e.collected_at DESC
    LIMIT 10
  `);

  console.table(r.rows);
} finally {
  await pool.end();
}
