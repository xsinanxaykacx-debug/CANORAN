import { pool } from "../src/db/pool.js";

const tables = [
  "matches",
  "events",
  "event_versions",
  "odds_snapshots",
  "match_archive_points"
];

try {
  for (const table of tables) {
    console.log(`\n========== ${table} ==========`);

    const columns = await pool.query(`
      SELECT
        column_name,
        data_type,
        udt_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = $1
      ORDER BY ordinal_position
    `, [table]);

    console.table(columns.rows);

    if (columns.rowCount === 0) {
      console.log("TABLO BULUNAMADI");
      continue;
    }

    const sample = await pool.query(`
      SELECT to_jsonb(t) AS record
      FROM public.${table} t
      LIMIT 3
    `);

    console.log("ÖRNEK KAYITLAR:");
    for (const row of sample.rows) {
      const record = row.record;

      if (table === "matches") {
        console.dir({
          id: record.id,
          home: record.home,
          away: record.away,
          status: record.status,
          minute: record.minute,
          score: record.score,
          raw_keys: record.raw ? Object.keys(record.raw) : [],
          raw_score: record.raw?.score,
          sourceScore: record.raw?.sourceScore,
          scoreData: record.raw?.scoreData
        }, { depth: 5 });
      } else {
        console.dir(record, { depth: 5 });
      }
    }
  }
} catch (e) {
  console.error("İNCELEME HATASI:", e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
