import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT id, home, away, score
    FROM matches
    WHERE score LIKE '{%'
      AND raw->'scoreData' IS NULL
    ORDER BY id
  `);

  const rows = r.rows.map(m => {
    const s = JSON.parse(m.score);
    return {
      id: m.id,
      home: m.home,
      away: m.away,
      provider: s.provider ?? null,
      minute: s.min ?? null,
      score_time: s.t ? new Date(Number(s.t)).toISOString() : null,
      source_provider: null
    };
  });

  console.table(rows);
} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
