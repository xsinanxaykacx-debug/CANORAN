import { pool } from "../src/db/pool.js";
import { isDeepStrictEqual } from "node:util";

try {
  const r = await pool.query(`
    SELECT id, home, away, score, raw->'scoreData' AS score_data
    FROM matches
    WHERE score LIKE '{%'
    ORDER BY id
  `);

  let identical = 0;
  let different = 0;
  let missing = 0;
  let invalidJson = 0;

  for (const m of r.rows) {
    if (m.score_data == null) {
      missing++;
      continue;
    }

    try {
      const parsed = JSON.parse(m.score);
      if (isDeepStrictEqual(parsed, m.score_data)) {
        identical++;
      } else {
        different++;
        console.log("FARKLI:", m.id, m.home, "-", m.away);
      }
    } catch {
      invalidJson++;
    }
  }

  console.log("\nSKOR KAYNAĞI KARŞILAŞTIRMASI");
  console.table([{
    total: r.rows.length,
    identical,
    different,
    missing,
    invalidJson
  }]);

} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
