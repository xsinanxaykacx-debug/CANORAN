import { pool } from "../src/db/pool.js";

try {
  await pool.query("BEGIN");

  const result = await pool.query(`
    UPDATE matches
    SET starts_at = (raw->>'startsAt')::timestamptz
    WHERE starts_at IS NULL
      AND raw->>'startsAt' IS NOT NULL
    RETURNING id, home, away, starts_at
  `);

  await pool.query("COMMIT");

  console.log("Aktarılan tarihler:", result.rowCount);
  console.table(result.rows.slice(0, 15));

  const check = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE starts_at IS NULL) AS missing_dates
    FROM matches
  `);

  console.table(check.rows);

} catch (error) {
  await pool.query("ROLLBACK");
  console.error(error);
} finally {
  await pool.end();
}
