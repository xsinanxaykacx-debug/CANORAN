import { pool } from "../src/db/pool.js";

const table = "score_cleanup_backup_20261213";

try {
  await pool.query("BEGIN");

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${table} (
      match_id TEXT PRIMARY KEY,
      original_score TEXT NOT NULL,
      backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    INSERT INTO ${table} (match_id, original_score)
    SELECT id, score
    FROM matches
    WHERE score ~ '^\\s*\\{.*\\}\\s*$'
    ON CONFLICT (match_id) DO NOTHING
  `);

  const check = await pool.query(`
    SELECT
      COUNT(*) AS backup_count,
      COUNT(*) FILTER (
        WHERE m.score IS DISTINCT FROM b.original_score
      ) AS mismatched
    FROM ${table} b
    LEFT JOIN matches m ON m.id = b.match_id
  `);

  const count = Number(check.rows[0].backup_count);
  const mismatched = Number(check.rows[0].mismatched);

  console.log("Yedek kayıt:", count);
  console.log("Değer uyuşmazlığı:", mismatched);

  if (count !== 141 || mismatched !== 0) {
    throw new Error("Yedek doğrulaması başarısız. İşlem geri alınıyor.");
  }

  await pool.query("COMMIT");
  console.log("KAYIT BAZLI YEDEK BAŞARILI.");
} catch (e) {
  await pool.query("ROLLBACK");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
