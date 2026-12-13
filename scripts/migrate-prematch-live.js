import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db/pool.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.join(here, "../migrations/20261213-prematch-live.sql");
const client = await pool.connect();

try {
  const prerequisites = await client.query(
    `SELECT
       to_regclass('matches') AS matches_table,
       to_regclass('match_archive_points') AS archive_table`
  );

  const state = prerequisites.rows[0];
  if (!state?.matches_table || !state?.archive_table) {
    throw new Error(
      "Ön koşul eksik: matches ve match_archive_points tabloları bulunamadı. Önce npm run db:schema çalıştırın."
    );
  }

  const sql = fs.readFileSync(migrationPath, "utf8").replace(/^\\uFEFF/, "");
  await client.query(sql);

  const result = await client.query(`
    SELECT
      (SELECT COUNT(*) FROM prematch_odds) AS prematch_rows,
      (SELECT COUNT(*) FROM match_archive_points WHERE phase = 'prematch') AS old_prematch_rows,
      (SELECT COUNT(*) FROM match_archive_points WHERE phase = 'live') AS live_rows,
      (SELECT COUNT(*) FROM matches WHERE opening_odds IS NOT NULL) AS opening_count,
      (SELECT COUNT(*) FROM matches WHERE closing_odds IS NOT NULL) AS closing_count,
      (SELECT COUNT(*) FROM matches WHERE live_started_at IS NOT NULL) AS live_started_count
  `);

  console.log("[MIGRATION] 20261213-prematch-live.sql başarıyla uygulandı.");
  console.table(result.rows);
} catch (error) {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Migration COMMIT edilmiş veya bağlantı transaction dışında olabilir.
  }
  console.error("[MIGRATION] Uygulama başarısız:", error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
