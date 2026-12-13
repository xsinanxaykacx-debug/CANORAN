import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT id, score, raw->'sourceScore' AS source_score,
           raw->'source' AS source,
           raw->'score' AS raw_score
    FROM matches
    WHERE score LIKE '{%'
      AND raw->'scoreData' IS NULL
    ORDER BY id
    LIMIT 3
  `);

  for (const m of r.rows) {
    console.log("\n========== MAÇ:", m.id, "==========");
    console.log("SCORE:", m.score);
    console.log("SOURCE SCORE:", JSON.stringify(m.source_score, null, 2));
    console.log("RAW SCORE:", JSON.stringify(m.raw_score, null, 2));
    console.log("SOURCE:", JSON.stringify(m.source, null, 2));
  }
} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
