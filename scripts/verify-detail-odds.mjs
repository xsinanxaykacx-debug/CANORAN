import {pool} from "../src/db/pool.js";
try{
 const q=await pool.query("SELECT match_id,captured_at,jsonb_array_length(odds) AS markets, (SELECT COALESCE(SUM(jsonb_array_length(x->'o')),0) FROM jsonb_array_elements(odds) x) AS outcomes FROM odds_snapshots WHERE key LIKE 'detail|%' ORDER BY captured_at DESC");
 console.log("DB DETAIL SNAPSHOTS",JSON.stringify(q.rows,null,2));
 const a=await fetch("http://127.0.0.1:3000/api/matches/3464665/odds?limit=10");const d=await a.json();
 console.log("API",JSON.stringify({status:a.status,ok:d.ok,count:d.count,snapshots:d.snapshots?.map(s=>({key:s.key,markets:s.odds?.length,outcomes:(s.odds||[]).reduce((n,m)=>n+(m.o?.length||0),0)}))},null,2));
}finally{await pool.end()}