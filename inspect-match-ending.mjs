import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT event_type, COUNT(*)::int AS adet,
           MAX(collected_at) AS son_kayit
    FROM events
    WHERE event_type ILIKE '%match%'
       OR event_type ILIKE '%end%'
    GROUP BY event_type
    ORDER BY adet DESC
  `);

  console.table(r.rows);
} finally {
  await pool.end();
}
