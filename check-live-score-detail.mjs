import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      m.id, m.home, m.away, m.status, m.minute,
      m.score, m.score_ht, m.score_ft,
      COUNT(e.id) AS event_count,
      MAX(e.collected_at) AS last_event
    FROM matches m
    LEFT JOIN events e ON e.match_id = m.id
    WHERE m.status IN ('1','2')
    GROUP BY m.id
    ORDER BY m.id
  `);
  console.table(r.rows);
} finally {
  await pool.end();
}
