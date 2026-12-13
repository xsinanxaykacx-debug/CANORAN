import { pool } from "../src/db/pool.js";
import { isDeepStrictEqual } from "node:util";

try {
  const r = await pool.query(`
    SELECT id, score, raw->'sourceScore' AS source_score,
           raw->'score' AS raw_score
    FROM matches
    WHERE score LIKE '{%'
      AND raw->'scoreData' IS NULL
    ORDER BY id
  `);

  let sourceMatch = 0;
  let rawMatch = 0;
  let neither = 0;

  for (const m of r.rows) {
    const parsed = JSON.parse(m.score);
    const sourceOK = m.source_score != null &&
      isDeepStrictEqual(parsed, m.source_score);
    const rawOK = m.raw_score != null &&
      isDeepStrictEqual(parsed, m.raw_score);

    if (sourceOK) sourceMatch++;
    if (rawOK) rawMatch++;
    if (!sourceOK && !rawOK) {
      neither++;
      console.log("EŞLEŞME YOK:", m.id);
    }
  }

  console.table([{
    total: r.rows.length,
    sourceScore_eslesme: sourceMatch,
    raw_score_eslesme: rawMatch,
    hicbiri: neither
  }]);
} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
