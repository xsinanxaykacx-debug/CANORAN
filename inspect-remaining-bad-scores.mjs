import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      id,
      home,
      away,
      LEFT(score, 180) AS score_preview,
      jsonb_typeof(raw) AS raw_type,
      CASE WHEN raw IS NULL THEN NULL
           ELSE (SELECT string_agg(key, ', ' ORDER BY key)
                 FROM jsonb_object_keys(raw) AS key)
      END AS raw_keys,
      raw->'scoreData' AS score_data,
      raw->'sourceScore' AS source_score
    FROM matches
    WHERE score LIKE '{%'
      AND raw->'scoreData' IS NULL
    ORDER BY id
  `);

  console.log("SCORE DATA BULUNMAYAN BOZUK KAYITLAR:", r.rows.length);
  console.table(r.rows);

} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
