import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      COUNT(*) FILTER (
        WHERE starts_at IS NULL
          AND raw->>'startsAt' IS NOT NULL
          AND (raw->>'startsAt')::timestamptz IS NOT NULL
      ) AS valid_dates,
      COUNT(*) FILTER (
        WHERE starts_at IS NOT NULL
          AND raw->>'startsAt' IS NOT NULL
          AND starts_at <> (raw->>'startsAt')::timestamptz
      ) AS conflicting_dates,
      COUNT(*) FILTER (
        WHERE raw->>'startsAt' IS NOT NULL
          AND (raw->>'startsAt')::timestamptz IS NULL
      ) AS invalid_dates
    FROM matches
  `);

  console.table(r.rows);

  const s = await pool.query(`
    SELECT id, home, away, status, minute, score, raw
    FROM matches
    WHERE starts_at IS NULL
      AND raw->>'startsAt' IS NULL
    ORDER BY id DESC
    LIMIT 5
  `);

  for (const m of s.rows) {
    console.log("\nMAÇ:", m.id, m.home, "-", m.away);
    console.log(JSON.stringify(m.raw, null, 2));
  }
} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
