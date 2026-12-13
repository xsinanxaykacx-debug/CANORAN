import "dotenv/config";
import { pool } from "../src/db/pool.js";
const c=await pool.connect();
try {
  await c.query("BEGIN");
  await c.query("ALTER TABLE migration_errors ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ");
  await c.query("ALTER TABLE migration_errors ADD COLUMN IF NOT EXISTS resolution_note TEXT");
  const r=await c.query(`
    UPDATE migration_errors
    SET resolved_at=COALESCE(resolved_at,NOW()),
        resolution_note=COALESCE(resolution_note,'Onarildi: ilgili eventVersion, legacy:<matchId>:<eventId> kimlikli ek event satirina baglandi; kaynak JSON ve IndexedDB degistirilmedi.')
    WHERE source_store='eventVersions'
      AND reason='eventVersion BRI match BRI ile uyusmuyor'
      AND resolved_at IS NULL
    RETURNING id
  `);
  const q=await c.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE resolved_at IS NOT NULL)::int AS resolved FROM migration_errors");
  if(r.rowCount!==45 || q.rows[0].resolved!==45) throw new Error("Beklenen 45 hata kaydi cozulmus olarak isaretlenmedi: updated="+r.rowCount+" totals="+JSON.stringify(q.rows[0]));
  await c.query("COMMIT");
  console.log(JSON.stringify({updated:r.rowCount,...q.rows[0]},null,2));
} catch(e) {await c.query("ROLLBACK");throw e;}
finally {c.release();await pool.end();}
