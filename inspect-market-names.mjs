import { pool } from "./src/db/pool.js";
const id="3464665";
try {
 const r=await pool.query("SELECT odds FROM matches WHERE id=$1",[id]);
 const s=await pool.query("SELECT odds FROM odds_snapshots WHERE match_id=$1 ORDER BY captured_at DESC LIMIT 1",[id]);
 const fmt=x=>(Array.isArray(x)?x:[]).map((m,i)=>({i,name:m.n??m.name??m.mn??null,sov:m.sov??null,outcomes:(m.o||[]).map(o=>({name:o.n,odd:o.odd}))}));
 console.log(JSON.stringify({matchMarkets:fmt(r.rows[0]?.odds),latestSnapshotMarkets:fmt(s.rows[0]?.odds)},null,2));
} finally {await pool.end()}