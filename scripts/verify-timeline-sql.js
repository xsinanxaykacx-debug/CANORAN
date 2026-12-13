import { pool } from "../src/db/pool.js";

try {
  const events = await pool.query(
    `SELECT e.id, e.match_id, e.bri, e.event_type, e.minute,
            e.first_collected_at, e.last_collected_at,
            m.bri AS match_bri, m.home, m.away
     FROM events e
     JOIN matches m ON m.id = e.match_id
     WHERE e.bri = $1
     ORDER BY e.last_collected_at DESC
     LIMIT 12`,
    [72478768]
  );
  const eventCount = await pool.query("SELECT COUNT(*)::int AS count FROM events WHERE bri = $1", [72478768]);
  const versionCount = await pool.query("SELECT COUNT(*)::int AS count FROM event_versions WHERE match_id = $1", ["3375799"]);
  const latestPoll = await pool.query("SELECT poll_type, started_at, completed_at, payload FROM polls ORDER BY id DESC LIMIT 1");
  console.log(JSON.stringify({
    latestEvents: events.rows,
    eventCount: eventCount.rows[0],
    versionCount: versionCount.rows[0],
    latestPoll: latestPoll.rows[0]
  }, null, 2));
} finally {
  await pool.end();
}
