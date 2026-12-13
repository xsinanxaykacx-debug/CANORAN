import "dotenv/config";
import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'match_archive_points'
    ORDER BY ordinal_position
  `);
  console.table(r.rows);
} catch (e) {
  console.error(e.message);
} finally {
  await pool.end();
}

