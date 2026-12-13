import "dotenv/config";
import fs from "node:fs";
import crypto from "node:crypto";
import { pool } from "../src/db/pool.js";

const source = JSON.parse(fs.readFileSync("data/live_archive_export.json", "utf8"));
const stores = source.stores ?? source;
const client = await pool.connect();
const report = { startedAt: new Date().toISOString(), syntheticEventsInserted: 0, eventVersionsInserted: 0, alreadyPresent: 0, errors: [] };

function getEventId(v) {
  return String(v.eventId ?? v.id ?? v._id ?? String(v.key ?? v.versionKey ?? "").split(":")[0]);
}
function getMatchId(v) {
  return String(v.iddaaMatchId ?? v.iddaa_match_id ?? v.matchId ?? "");
}
function getPayload(v) {
  return v.event && typeof v.event === "object" ? v.event : v;
}
function getBri(v, payload) {
  const value = v.bri ?? v.sportradarId ?? v.sportradar_id ?? payload.matchid ?? null;
  return value == null ? null : Number(value);
}

try {
  await client.query("BEGIN");
  const matchRows = await client.query("SELECT id,bri FROM matches");
  const matches = new Map(matchRows.rows.map(m => [String(m.id), m]));
  const eventRows = await client.query("SELECT id,match_id,bri FROM events");
  const events = new Map(eventRows.rows.map(e => [String(e.id), e]));
  const affected = [];

  for (const v of stores.eventVersions) {
    const eventId = getEventId(v);
    const matchId = getMatchId(v);
    const existing = events.get(eventId);
    if (!existing || String(existing.match_id) === matchId) continue;
    affected.push({ v, eventId, matchId, existing });
  }

  const pairs = new Map();
  for (const item of affected) pairs.set(item.eventId + "|" + item.matchId, item);
  if (pairs.size !== 45) throw new Error("Beklenen 45 benzersiz çakışma yerine " + pairs.size + " bulundu.");

  for (const [pair, item] of pairs) {
    const { v, eventId, matchId } = item;
    const match = matches.get(matchId);
    if (!match) throw new Error("Maç bulunamadı: " + matchId + " (" + pair + ")");
    const payload = getPayload(v);
    const bri = getBri(v, payload);
    if (bri == null || match.bri == null || bri !== Number(match.bri)) {
      throw new Error("Kaynak BRI ile maç BRI eşleşmiyor: " + pair + " / " + bri + " != " + match.bri);
    }
    const syntheticId = "legacy:" + matchId + ":" + eventId;
    const collectedAt = v.collectedAt ?? v.firstCollectedAt ?? v.lastCollectedAt;
    const minuteValue = v.minute ?? payload.minute ?? payload.time;
    await client.query(
      `INSERT INTO events(id,match_id,bri,event_type,minute,period,provider,collected_at,first_collected_at,last_collected_at,payload)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
       ON CONFLICT(id) DO NOTHING`,
      [syntheticId, matchId, bri, payload.type ?? payload.eventType ?? null,
       Number.isFinite(Number(minuteValue)) ? Number(minuteValue) : null,
       Number.isFinite(Number(v.period ?? payload.period)) ? Number(v.period ?? payload.period) : null,
       v.provider ?? payload.provider ?? null, collectedAt ?? null,
       v.firstCollectedAt ?? collectedAt ?? null, v.lastCollectedAt ?? collectedAt ?? null,
       JSON.stringify(payload)]
    );
    events.set(syntheticId, { id: syntheticId, match_id: matchId, bri });
    const key = String(v.key ?? v.versionKey ?? crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex"));
    const existingVersion = await client.query("SELECT event_id,match_id FROM event_versions WHERE key=$1", [key]);
    if (existingVersion.rowCount) {
      if (String(existingVersion.rows[0].event_id) !== syntheticId || String(existingVersion.rows[0].match_id) !== matchId) {
        throw new Error("Mevcut version anahtarı farklı ilişkiye bağlı: " + key);
      }
      report.alreadyPresent++;
      continue;
    }
    if (!collectedAt) throw new Error("collectedAt eksik: " + key);
    await client.query(
      `INSERT INTO event_versions(key,event_id,match_id,collected_at,payload)
       VALUES($1,$2,$3,$4,$5::jsonb)`,
      [key, syntheticId, matchId, collectedAt, JSON.stringify(payload)]
    );
    report.syntheticEventsInserted++;
    report.eventVersionsInserted++;
  }

  const integrity = await client.query(`
    SELECT
      (SELECT COUNT(*) FROM events e LEFT JOIN matches m ON m.id=e.match_id WHERE m.id IS NULL) AS events_orphan,
      (SELECT COUNT(*) FROM event_versions v LEFT JOIN matches m ON m.id=v.match_id WHERE m.id IS NULL) AS versions_orphan_match,
      (SELECT COUNT(*) FROM event_versions v LEFT JOIN events e ON e.id=v.event_id WHERE e.id IS NULL) AS versions_orphan_event,
      (SELECT COUNT(*) FROM events e JOIN matches m ON m.id=e.match_id WHERE e.bri IS NOT NULL AND m.bri IS NOT NULL AND e.bri<>m.bri) AS event_bri_mismatch,
      (SELECT COUNT(*) FROM event_versions v JOIN events e ON e.id=v.event_id WHERE v.match_id<>e.match_id) AS version_parent_match_mismatch
  `);
  report.integrity = integrity.rows[0];
  const counts = await client.query(`
    SELECT
      (SELECT COUNT(*) FROM matches) AS matches,
      (SELECT COUNT(*) FROM odds_snapshots) AS odds_snapshots,
      (SELECT COUNT(*) FROM events) AS events,
      (SELECT COUNT(*) FROM event_versions) AS event_versions,
      (SELECT COUNT(*) FROM polls) AS polls,
      (SELECT COUNT(*) FROM migration_errors) AS migration_errors
  `);
  report.counts = counts.rows[0];
  if (Object.values(report.integrity).some(x => Number(x) !== 0)) {
    throw new Error("Bütünlük kontrolü sıfır değil: " + JSON.stringify(report.integrity));
  }
  if (Number(report.counts.event_versions) !== stores.eventVersions.length) {
    throw new Error("event_versions hedef sayısı kaynakla eşleşmiyor.");
  }
  await client.query("COMMIT");
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync("data/migration-repair-report.json", JSON.stringify(report, null, 2), "utf8");
  console.log("[REPAIR_REPORT] data/migration-repair-report.json");
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  console.error("[REPAIR_ABORTED]", error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
