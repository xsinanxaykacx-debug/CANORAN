import { pool } from "./src/db/pool.js";
const id = "3464665";
try {
 const m = await pool.query("SELECT id, jsonb_typeof(odds) AS odds_type, CASE WHEN jsonb_typeof(odds)='array' THEN jsonb_array_length(odds) ELSE NULL END AS market_count, updated_at FROM matches WHERE id=$1",[id]);
 const s = await pool.query("SELECT key,captured_at,jsonb_typeof(odds) AS odds_type, CASE WHEN jsonb_typeof(odds)='array' THEN jsonb_array_length(odds) ELSE NULL END AS market_count FROM odds_snapshots WHERE match_id=$1 ORDER BY captured_at DESC LIMIT 10",[id]);
 const details = await pool.query("SELECT captured_at, jsonb_array_length(odds) AS n, (SELECT COUNT(*) FROM jsonb_array_elements(odds) x WHERE jsonb_typeof(x->'o')='array') AS with_outcomes FROM odds_snapshots WHERE match_id=$1 ORDER BY captured_at DESC LIMIT 1",[id]);
 console.log(JSON.stringify({match:m.rows,snapshots:s.rows,latestDetails:details.rows},null,2));
} catch(e) { console.error(e.message); process.exitCode=1; } finally { await pool.end(); }