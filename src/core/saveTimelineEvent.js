import { pool } from "../db/pool.js";
import { validateEventIdentity } from "./validateEventIdentity.js";

export async function saveTimelineEvent(iddaaId, event, collectedAtISO, timelineBri) {
  if (!event || typeof event !== "object") throw new TypeError("event must be an object");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const matchResult = await client.query(
      "SELECT id, bri, home, away FROM matches WHERE id = $1 FOR KEY SHARE",
      [String(iddaaId)]
    );
    const match = matchResult.rows[0];
    const validation = validateEventIdentity({ match, event, timelineBri });
    if (!validation.ok) {
      await client.query("ROLLBACK");
      return { saved: false, reason: validation.reason };
    }

    const eventId = String(event._id ?? event.id);
    if (!eventId || eventId === "undefined") throw new Error("event id missing");
    const collectedAt = new Date(collectedAtISO);
    if (Number.isNaN(collectedAt.getTime())) throw new Error("invalid collectedAtISO");
    const minute = Number.isFinite(Number(event.minute)) ? Number(event.minute) : null;
    const eventType = String(event.type ?? event.eventType ?? event.name ?? "unknown");
    const provider = event.provider == null ? null : String(event.provider);

    await client.query(
      `INSERT INTO events
       (id, match_id, bri, event_type, minute, period, provider, collected_at, first_collected_at, last_collected_at, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$8,$9::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         last_collected_at = GREATEST(events.last_collected_at, EXCLUDED.last_collected_at),
         payload = EXCLUDED.payload`,
      [eventId, String(match.id), Number(match.bri), eventType, minute,
       Number.isFinite(Number(event.period)) ? Number(event.period) : null,
       provider, collectedAt.toISOString(), JSON.stringify(event)]
    );
    const versionKey = eventId + "|" + collectedAt.toISOString();
    await client.query(
      `INSERT INTO event_versions (key,event_id,match_id,collected_at,payload)
       VALUES ($1,$2,$3,$4,$5::jsonb) ON CONFLICT (key) DO NOTHING`,
      [versionKey, eventId, String(match.id), collectedAt.toISOString(), JSON.stringify(event)]
    );
    await client.query("COMMIT");
    return { saved: true, eventId, matchId: String(match.id), identitySource: validation.identitySource };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
