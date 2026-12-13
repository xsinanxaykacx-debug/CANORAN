import "dotenv/config";
import { pool } from "../src/db/pool.js";
const q = await pool.query(`
 SELECT id,bri,home,away,status,minute,score,raw
 FROM matches WHERE raw IS NOT NULL
 ORDER BY updated_at DESC LIMIT 8
`);
for (const r of q.rows) {
 const raw = r.raw;
 console.log(JSON.stringify({
  id:r.id,bri:r.bri,home:r.home,away:r.away,status:r.status,minute:r.minute,
  score:r.score,raw_type:Array.isArray(raw)?"array":typeof raw,
  raw_keys:raw && typeof raw==="object" ? Object.keys(raw) : [],
  raw_sample:raw
 },null,2));
}
await pool.end();