import { pool } from "../src/db/pool.js";

try {
  const raw = await pool.query(`
    SELECT id, jsonb_pretty(raw) AS raw_json
    FROM matches
    WHERE id IN ('3468940','3400475','3464804')
  `);

  console.log("\n--- HAM MAÇ VERİSİ ---");
  for (const row of raw.rows) {
    console.log("\nMAÇ:", row.id);
    console.log(row.raw_json);
  }

  const events = await pool.query(`
    SELECT event_type, COUNT(*)::int AS adet
    FROM events
    GROUP BY event_type
    ORDER BY adet DESC
    LIMIT 40
  `);

  console.log("\n--- EVENT TÜRLERİ ---");
  console.table(events.rows);

  const recent = await pool.query(`
    SELECT match_id, event_type, minute, period,
           payload, collected_at
    FROM events
    ORDER BY collected_at DESC
    LIMIT 15
  `);

  console.log("\n--- SON 15 OLAY ---");
  console.table(recent.rows);
} finally {
  await pool.end();
}
