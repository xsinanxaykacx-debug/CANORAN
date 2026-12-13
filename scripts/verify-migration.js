import "dotenv/config";
import fs from "node:fs";
import { pool } from "../src/db/pool.js";

const source = JSON.parse(fs.readFileSync("data/live_archive_export.json", "utf8"));
const s = source.stores ?? source;
const client = await pool.connect();

try {
  const q = await client.query(`
    SELECT
      (SELECT COUNT(*) FROM matches) AS matches,
      (SELECT COUNT(*) FROM odds_snapshots) AS odds_snapshots,
      (SELECT COUNT(*) FROM events) AS events,
      (SELECT COUNT(*) FROM event_versions) AS event_versions,
      (SELECT COUNT(*) FROM polls) AS polls,
      (SELECT COUNT(*) FROM migration_errors) AS migration_errors,
      (SELECT COUNT(*) FROM events WHERE id LIKE 'legacy:%') AS legacy_events,
      (SELECT COUNT(*) FROM event_versions WHERE event_id LIKE 'legacy:%') AS legacy_event_versions,
      (SELECT COUNT(*) FROM events e LEFT JOIN matches m ON m.id=e.match_id WHERE m.id IS NULL) AS events_orphan,
      (SELECT COUNT(*) FROM event_versions v LEFT JOIN matches m ON m.id=v.match_id WHERE m.id IS NULL) AS versions_orphan_match,
      (SELECT COUNT(*) FROM event_versions v LEFT JOIN events e ON e.id=v.event_id WHERE e.id IS NULL) AS versions_orphan_event,
      (SELECT COUNT(*) FROM events e JOIN matches m ON m.id=e.match_id WHERE e.bri IS NOT NULL AND m.bri IS NOT NULL AND e.bri<>m.bri) AS event_bri_mismatch,
      (SELECT COUNT(*) FROM event_versions v JOIN events e ON e.id=v.event_id WHERE v.match_id<>e.match_id) AS version_parent_match_mismatch,
      (SELECT COUNT(*) FROM event_versions v JOIN events e ON e.id=v.event_id WHERE v.event_id LIKE 'legacy:%' AND e.match_id<>v.match_id) AS legacy_wrong_match
  `);

  const counts = q.rows[0];
  const versions = await client.query("SELECT key,event_id,match_id FROM event_versions");
  const byKey = new Map(versions.rows.map(row => [String(row.key), row]));
  const events = await client.query("SELECT id,match_id,bri FROM events");
  const eventById = new Map(events.rows.map(row => [String(row.id), row]));
  const matches = await client.query("SELECT id,bri FROM matches");
  const matchById = new Map(matches.rows.map(row => [String(row.id), row]));

  let missingKeys = 0, wrongMatch = 0, wrongParent = 0, briMismatch = 0, missingMatchId = 0;
  for (const v of s.eventVersions) {
    const key = String(v.key ?? v.versionKey ?? "");
    const eventId = String(v.eventId ?? v.id ?? v._id ?? key.split(":")[0]);
    const matchId = String(v.iddaaMatchId ?? v.iddaa_match_id ?? v.matchId ?? "");
    const row = byKey.get(key);
    if (!row) { missingKeys++; continue; }
    if (!matchById.has(matchId)) { missingMatchId++; continue; }
    if (String(row.match_id) !== matchId) wrongMatch++;
    const sourceEvent = eventById.get(eventId);
    const expectedEventId = sourceEvent && String(sourceEvent.match_id) === matchId
      ? eventId
      : "legacy:" + matchId + ":" + eventId;
    if (String(row.event_id) !== expectedEventId) wrongParent++;
    const expectedBri = Number(v.bri ?? v.sportradarId ?? v.sportradar_id);
    const matchBri = Number(matchById.get(matchId).bri);
    if (Number.isFinite(expectedBri) && expectedBri !== matchBri) briMismatch++;
  }

  const sourceCounts = {
    matches: s.matches.length,
    odds_snapshots: s.oddsSnapshots.length,
    source_events: s.events.length,
    event_versions: s.eventVersions.length,
    polls: s.polls.length
  };
  const result = {
    sourceCounts,
    targetCounts: counts,
    versionCoverage: {
      source: s.eventVersions.length,
      target: versions.rows.length,
      missingKeys, wrongMatch, wrongParent, missingMatchId, briMismatch
    },
    collisionCoverage: {
      expectedAdditionalEvents: 45,
      actualAdditionalEvents: Number(counts.legacy_events),
      versionsLinkedToAdditionalEvents: Number(counts.legacy_event_versions),
      orphanAdditionalVersions: Number(counts.versions_orphan_event),
      wrongMatchAdditionalVersions: Number(counts.legacy_wrong_match)
    }
  };
  console.log("=== VERIFY MIGRATION ===");
  console.log(JSON.stringify(result, null, 2));

  const zeroChecks = [
    "events_orphan", "versions_orphan_match", "versions_orphan_event",
    "event_bri_mismatch", "version_parent_match_mismatch", "legacy_wrong_match"
  ];
  const failed =
    zeroChecks.some(key => Number(counts[key]) !== 0) ||
    missingKeys + wrongMatch + wrongParent + missingMatchId + briMismatch > 0 ||
    Number(counts.matches) !== s.matches.length ||
    Number(counts.odds_snapshots) !== s.oddsSnapshots.length ||
    Number(counts.event_versions) !== s.eventVersions.length ||
    Number(counts.polls) !== s.polls.length ||
    Number(counts.events) !== s.events.length + 45 ||
    Number(counts.legacy_events) !== 45 ||
    Number(counts.legacy_event_versions) !== 45;

  console.log(failed ? "VERIFY FAILED" : "VERIFY PASSED");
  if (failed) process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
