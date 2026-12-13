import "dotenv/config";
import { pool } from "../src/db/pool.js";

try {
  console.log("\n--- SON 15 YATAY KAYIT ---");
  const points = await pool.query(`
    SELECT id, match_id, phase, captured_at, signature
    FROM match_archive_points
    ORDER BY id DESC
    LIMIT 15
  `);
  console.table(points.rows);

  console.log("\n--- SON 15 MAÇ ÖNÜ KAYDI ---");
  const prematch = await pool.query(`
    SELECT id, match_id, captured_at, signature
    FROM prematch_odds
    ORDER BY id DESC
    LIMIT 15
  `);
  console.table(prematch.rows);

  console.log("\n--- KAYIT FONKSİYONU ÇAĞRI NOKTALARI ---");
  const calls = await pool.query(`
    SELECT COUNT(*) AS toplam
    FROM matches
  `);
  console.table(calls.rows);
} finally {
  await pool.end();
}
