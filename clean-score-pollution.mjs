import { pool } from "../src/db/pool.js";

const backup = "score_cleanup_backup_20261213";

try {
  await pool.query("BEGIN");

  const before = await pool.query(`
    SELECT COUNT(*) AS n
    FROM matches m
    JOIN ${backup} b ON b.match_id = m.id
    WHERE m.score = b.original_score
      AND m.score ~ '^\\s*\\{.*\\}\\s*$'
  `);

  const eligible = Number(before.rows[0].n);

  if (eligible !== 141) {
    throw new Error(`Beklenen 141 kayıt, bulunan ${eligible}. Temizlik iptal.`);
  }

  const result = await pool.query(`
    UPDATE matches m
    SET score = NULL
    FROM ${backup} b
    WHERE m.id = b.match_id
      AND m.score = b.original_score
      AND m.score ~ '^\\s*\\{.*\\}\\s*$'
    RETURNING m.id
  `);

  if (result.rowCount !== 141) {
    throw new Error(`141 yerine ${result.rowCount} kayıt temizlendi. Geri alınıyor.`);
  }

  const verify = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE m.score IS NULL) AS cleaned,
      COUNT(*) FILTER (
        WHERE m.score IS NOT NULL
          AND m.score ~ '^\\s*\\{.*\\}\\s*$'
      ) AS remaining_json,
      COUNT(*) FILTER (
        WHERE m.score ~ '^[0-9]{1,2}-[0-9]{1,2}$'
      ) AS normal_scores
    FROM matches m
    JOIN ${backup} b ON b.match_id = m.id
  `);

  const v = verify.rows[0];

  if (Number(v.cleaned) !== 141 || Number(v.remaining_json) !== 0) {
    throw new Error("Son doğrulama başarısız. Geri alınıyor.");
  }

  await pool.query("COMMIT");

  console.log("TEMİZLİK BAŞARILI");
  console.table([v]);
  console.log("Güncellenen kayıt:", result.rowCount);
} catch (e) {
  await pool.query("ROLLBACK");
  console.error("İŞLEM GERİ ALINDI:", e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
