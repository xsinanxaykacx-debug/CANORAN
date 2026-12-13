import { pool } from "../src/db/pool.js";

try {
  const r = await pool.query(`
    SELECT id, home, away, status, minute, score,
           raw->'sourceScore' AS source_score
    FROM matches
    WHERE score IS NOT NULL
      AND raw->'sourceScore'->'ht' IS NOT NULL
      AND raw->'sourceScore'->'at' IS NOT NULL
    ORDER BY updated_at DESC
    LIMIT 30
  `);

  let matched = 0;

  for (const m of r.rows) {
    const home = m.source_score?.ht?.c;
    const away = m.source_score?.at?.c;
    const derived = home != null && away != null
      ? `${home}-${away}` : null;
    const same = derived === m.score;

    if (same) matched++;

    console.log({
      id: m.id,
      match: `${m.home} - ${m.away}`,
      status: m.status,
      minute: m.minute,
      storedScore: m.score,
      sourceScore: derived,
      matchResult: same ? "AYNI" : "FARKLI"
    });
  }

  console.log("\nKARŞILAŞTIRMA:", matched, "/", r.rows.length);

} catch (e) {
  console.error(e);
} finally {
  await pool.end();
}
