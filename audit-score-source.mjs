import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT
      id,
      home,
      away,
      status,
      minute,
      score,
      raw->'sourceScore' AS source_score,
      raw->'scoreHome' AS score_home,
      raw->'scoreAway' AS score_away,
      raw->'source'->>'d' AS source_date
    FROM matches
    WHERE raw ? 'sourceScore'
    ORDER BY updated_at DESC
    LIMIT 10
  `);

  for (const m of r.rows) {
    console.log("\n================================");
    console.log("MAÇ:", m.id, m.home, "-", m.away);
    console.log("STATUS:", m.status, "DAKİKA:", m.minute);
    console.log("MEVCUT SKOR:", m.score);
    console.log("SOURCE DATE:", m.source_date);
    console.log("SOURCE SCORE:", JSON.stringify(m.source_score, null, 2));
    console.log("HOME:", JSON.stringify(m.score_home, null, 2));
    console.log("AWAY:", JSON.stringify(m.score_away, null, 2));
  }

} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
