import { pool } from "../src/db/pool.js";

try {
  for (let i = 1; i <= 3; i++) {
    const r = await pool.query(`
      SELECT
        COUNT(*) FILTER (
          WHERE status = '1'
        ) AS live_count,
        COUNT(*) FILTER (
          WHERE status = '1'
            AND score ~ '^[0-9]{1,2}-[0-9]{1,2}$'
        ) AS valid_live_scores,
        COUNT(*) FILTER (
          WHERE status = '1'
            AND score IS NOT NULL
            AND score ~ '^\\s*\\{'
        ) AS json_live_scores,
        MAX(updated_at) FILTER (
          WHERE status = '1'
        ) AS latest_update
      FROM matches
    `);

    console.log(`\n--- ÖLÇÜM ${i}/3 ---`);
    console.table(r.rows);

    if (i < 3) {
      await new Promise(resolve => setTimeout(resolve, 15000));
    }
  }
} finally {
  await pool.end();
}
