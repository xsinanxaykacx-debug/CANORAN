import "dotenv/config";
import { pool } from "../src/db/pool.js";
const constraints = [
  ["odds_snapshots","odds_snapshots_match_id_fkey","match_id","matches","id"],
  ["events","events_match_id_fkey","match_id","matches","id"],
  ["event_versions","event_versions_event_id_fkey","event_id","events","id"],
  ["event_versions","event_versions_match_id_fkey","match_id","matches","id"]
];
const client = await pool.connect();
try {
  await client.query("BEGIN");
  for (const [table,name,column,parent,parentColumn] of constraints) {
    const exists = await client.query(
      "SELECT 1 FROM pg_constraint WHERE conname=$1 AND conrelid=$2::regclass",
      [name,table]
    );
    if (exists.rowCount) { console.log("[FK] mevcut:", name); continue; }
    const orphan = await client.query(
      `SELECT t.${column} FROM ${table} t LEFT JOIN ${parent} p ON p.${parentColumn}=t.${column} WHERE p.${parentColumn} IS NULL LIMIT 1`
    );
    if (orphan.rowCount) throw new Error(`Orphan ${table}.${column}: ${orphan.rows[0][column]}`);
    await client.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${parent}(${parentColumn}) ON DELETE RESTRICT`);
    console.log("[FK] added",name);
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  console.error("[FK] aborted:",error.message);
  process.exitCode=1;
} finally {
  client.release();
  await pool.end();
}
