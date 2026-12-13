import { readFile } from "node:fs/promises";
import { pool } from "../src/db/pool.js";
try {
 const sql=await readFile(new URL("../src/db/archive-schema.sql", import.meta.url),"utf8");
 await pool.query(sql);
 console.log("[ARCHIVE SCHEMA] match_archive_points hazır.");
} catch(e) { console.error("[ARCHIVE SCHEMA HATA]",e); process.exitCode=1; }
finally { await pool.end(); }
