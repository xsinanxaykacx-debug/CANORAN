import { pool } from "../src/db/pool.js";

const ids = [
  "3373096", "3375771", "3464727", "3464728", "3464729",
  "3464730", "3464733", "3464852", "3464867",
  "3464738", "3464838",
  "3464851", "3464889", "3464904", "3464923",
  "3466010", "3468936"
];

try {
  const result = await pool.query(`
    SELECT
      e.match_id,
      m.home,
      m.away,
      e.event_type,
      e.minute,
      e.period,
      e.collected_at,
      e.payload->>'name' AS event_name,
      e.payload->>'time' AS event_minute,
      e.payload->>'seconds' AS event_seconds,
      e.payload->>'uts' AS event_uts,
      e.payload->>'updated_uts' AS updated_uts,
      e.payload->>'team' AS team,
      e.payload->>'penalty' AS penalty,
      e.payload->>'owngoal' AS own_goal,
      e.payload->>'disabled' AS disabled,
      e.payload->>'reason' AS cancel_reason,
      e.payload->>'_id' AS event_id,
      e.payload->>'_doctype' AS doctype,
      e.payload->'result' AS result,
      e.payload->'periodscore' AS periodscore,
      e.payload->'matchStatus'->>'name' AS match_status
    FROM events e
    LEFT JOIN matches m ON m.id = e.match_id
    WHERE e.match_id = ANY($1::text[])
      AND e.event_type IN (
        'goal',
        'periodscore',
        'match_ended',
        'canceled_event',
        'penalty',
        'penalty_missed',
        'penalty_rewarded'
      )
    ORDER BY
      e.match_id,
      CASE
        WHEN e.payload->>'seconds' ~ '^-?[0-9]+$'
        THEN (e.payload->>'seconds')::integer
        ELSE 999999
      END,
      e.collected_at
  `, [ids]);

  let current = null;

  for (const row of result.rows) {
    if (current !== row.match_id) {
      current = row.match_id;
      console.log(`\n========== ${row.match_id} | ${row.home} - ${row.away} ==========`);
    }

    console.log(JSON.stringify(row, null, 2));
  }

  console.log(`\nToplam skor olayı: ${result.rows.length}`);
  console.log("DENETİM TAMAMLANDI: Hiçbir kayıt değiştirilmedi.");
} catch (error) {
  console.error("DENETİM HATASI:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
