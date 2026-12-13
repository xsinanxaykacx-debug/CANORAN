import { pool } from "../src/db/pool.js";

const r = await pool.query(`
  SELECT status, COUNT(*)::int AS adet
  FROM matches
  GROUP BY status
  ORDER BY status
`);

console.table(r.rows);

const schema = await pool.query(`
  SELECT column_name
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'matches'
  ORDER BY ordinal_position
`);

console.log("MATCHES alanları:");
console.table(schema.rows);

const table = await pool.query(`
  SELECT to_regclass('public.prematch_odds') AS prematch_table
`);

console.log("PREMATCH tablosu:", table.rows[0]);

await pool.end();

