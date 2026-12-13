import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db/pool.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, "../migrations/20261213-prematch-live.sql");

try {
  const sql = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  await pool.query(sql);

  const result = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM prematch_odds) AS prematch_rows,
      (SELECT COUNT(*) FROM match_archive_points WHERE phase = 'prematch') AS old_prematch_rows,
      (SELECT COUNT(*) FROM match_archive_points WHERE phase = 'live') AS live_rows,
      (SELECT COUNT(*) FROM matches WHERE opening_odds IS NOT NULL) AS opening_count,
      (SELECT COUNT(*) FROM matches WHERE closing_odds IS NOT NULL) AS closing_count
  `);

  console.log("[MIGRATION] Tamamlandı.");
  console.table(result.rows);
} catch (error) {
  console.error("[MIGRATION] HATA:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}