import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      m.id,
      m.home,
      m.away,
      m.status,
      m.minute,
      m.score,
      m.live_started_at,
      m.raw->>'s' AS raw_status,
      m.raw->>'type' AS raw_type,
      m.raw->>'st' AS raw_st,
      m.raw->>'d' AS raw_date,
      EXISTS (
        SELECT 1 FROM events e
        WHERE e.match_id = m.id
          AND e.event_type = 'matchended'
      ) AS has_matchended
    FROM matches m
    WHERE m.status IN ('0','1','2') OR m.status IS NULL
    ORDER BY
      CASE WHEN m.status = '1' THEN 0
           WHEN m.status = '2' THEN 1
           ELSE 2 END,
      m.updated_at DESC
    LIMIT 20
  `);

  console.table(r.rows);
} finally {
  await pool.end();
}
