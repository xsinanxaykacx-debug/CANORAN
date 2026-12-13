import { pool } from "../src/db/pool.js";

try {
  const result = await pool.query(`
    SELECT
      e.match_id,
      e.bri,
      COUNT(*)::int AS event_sayisi,
      COUNT(DISTINCT e.id)::int AS benzersiz_event,
      COUNT(v.key)::int AS version_sayisi
    FROM events e
    LEFT JOIN event_versions v ON v.event_id = e.id
    WHERE e.last_collected_at >= NOW() - INTERVAL '10 minutes'
    GROUP BY e.match_id, e.bri
    ORDER BY e.match_id
  `);
  const totals = result.rows.reduce((acc, row) => {
    acc.matches++;
    acc.events += row.event_sayisi;
    acc.versions += row.version_sayisi;
    if (row.event_sayisi !== row.benzersiz_event) acc.duplicateGroups++;
    if (row.version_sayisi < row.event_sayisi) acc.versionDeficitGroups++;
    return acc;
  }, { matches: 0, events: 0, versions: 0, duplicateGroups: 0, versionDeficitGroups: 0 });
  console.log("[RECENT_TIMELINE_SQL]", JSON.stringify({ rows: result.rows, totals }, null, 2));
  if (totals.matches === 0) process.exitCode = 2;
  if (totals.duplicateGroups || totals.versionDeficitGroups) process.exitCode = 1;
} catch (error) {
  console.error("[RECENT_TIMELINE_SQL_ERROR]", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
