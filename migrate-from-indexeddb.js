import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pool } from "../src/db/pool.js";

const file = process.argv[2];
if (!file) {
  console.error("Kullanim: npm run migrate:indexeddb -- <JSON-dosya-yolu>");
  process.exit(2);
}
const source = JSON.parse(fs.readFileSync(file, "utf8"));
const stores = source.stores ?? source;
const storeNames = ["matches", "oddsSnapshots", "events", "eventVersions", "polls"];
for (const name of storeNames) {
  if (!Array.isArray(stores[name])) throw new Error("JSON icinde " + name + " dizisi yok.");
}

const report = {
  source: file,
  startedAt: new Date().toISOString(),
  counts: Object.fromEntries(storeNames.map(k => [k, stores[k].length])),
  inserted: {},
  skipped: {},
  errors: []
};
const client = await pool.connect();
const idMap = new Map();
const briMap = new Map();
const matchById = new Map();

function json(value) { return JSON.stringify(value ?? {}); }
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  }
  return value;
}
function importKey(row) {
  return crypto.createHash("sha256").update(JSON.stringify(stable(row))).digest("hex");
}
function resolveMatch(rawId, explicitId) {
  if (explicitId != null && idMap.has(String(explicitId))) return idMap.get(String(explicitId));
  if (rawId == null) return null;
  const value = String(rawId);
  if (idMap.has(value)) return idMap.get(value);
  if (briMap.has(value)) return briMap.get(value) || null;
  return null;
}
function getVersionEventId(v) {
  if (v.eventId != null) return String(v.eventId);
  if (v.id != null) return String(v.id);
  if (v._id != null) return String(v._id);
  if (v.key != null) return String(v.key).split(":")[0];
  if (v.versionKey != null) return String(v.versionKey).split(":")[0];
  return "";
}
async function rowSavepoint(store, key, record, fn) {
  const sp = "sp_" + crypto.randomBytes(6).toString("hex");
  await client.query("SAVEPOINT " + sp);
  try {
    const inserted = await fn();
    await client.query("RELEASE SAVEPOINT " + sp);
    report.inserted[store] = (report.inserted[store] || 0) + (inserted ? 1 : 0);
    report.skipped[store] = (report.skipped[store] || 0) + (inserted ? 0 : 1);
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT " + sp);
    await client.query("RELEASE SAVEPOINT " + sp);
    report.errors.push({ store, key: String(key ?? ""), reason: error.message });
    await client.query(
      "INSERT INTO migration_errors(source_store,source_key,reason,source_record) VALUES($1,$2,$3,$4::jsonb)",
      [store, String(key ?? ""), error.message, json(record)]
    );
  }
}

try {
  await client.query("BEGIN");

  for (const m of stores.matches) {
    await rowSavepoint("matches", m.id, m, async () => {
      if (m.id == null || String(m.id) === "") throw new Error("match id missing");
      const id = String(m.id);
      const bri = m.bri == null || Number(m.bri) <= 0 ? null : Number(m.bri);
      if (bri !== null && !Number.isSafeInteger(bri)) throw new Error("invalid BRI");
      const r = await client.query(
        `INSERT INTO matches(id,bri,home,away,competition,status,minute,score,starts_at,odds,raw)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)
         ON CONFLICT(id) DO NOTHING RETURNING id`,
        [id, bri, m.homeTeam ?? m.home ?? null, m.awayTeam ?? m.away ?? null,
         m.competition ?? m.league ?? null, m.status ?? null,
         Number.isFinite(Number(m.minute)) ? Number(m.minute) : null,
         typeof m.score === "string" && /^\d{1,2}\s*[-–:]\s*\d{1,2}$/.test(m.score.trim()) ? m.score.trim().replace(/[–:]/, "-") : null, m.startsAt ?? m.starts_at ?? null,
         json(m.odds ?? m.markets), json(m)]
      );
      return r.rowCount > 0;
    });
  }

  const allMatches = await client.query("SELECT id,bri FROM matches");
  for (const m of allMatches.rows) {
    const id = String(m.id);
    idMap.set(id, id);
    matchById.set(id, m);
    if (m.bri != null) {
      const key = String(m.bri);
      if (briMap.has(key) && briMap.get(key) !== id) briMap.set(key, null);
      else if (!briMap.has(key)) briMap.set(key, id);
    }
  }

  for (const s of stores.oddsSnapshots) {
    await rowSavepoint("oddsSnapshots", s.key, s, async () => {
      const matchId = resolveMatch(s.matchId, s.iddaaMatchId);
      if (!matchId) throw new Error("snapshot matchId eslesmedi");
      const key = String(s.key ?? importKey(s));
      const capturedAt = s.capturedAt ?? s.collectedAt ?? s.timestamp;
      if (!capturedAt) throw new Error("snapshot capturedAt missing");
      const r = await client.query(
        `INSERT INTO odds_snapshots(key,match_id,captured_at,odds,raw)
         VALUES($1,$2,$3,$4::jsonb,$5::jsonb)
         ON CONFLICT(key) DO NOTHING RETURNING key`,
        [key, matchId, capturedAt, json(s.odds ?? s.markets), json(s)]
      );
      return r.rowCount > 0;
    });
  }

  const resolvedEvents = new Map();
  for (const e of stores.events) {
    await rowSavepoint("events", e.id, e, async () => {
      const explicit = e.iddaaMatchId ?? e.iddaa_match_id;
      const matchId = resolveMatch(explicit ?? e.matchId, explicit);
      if (!matchId) throw new Error("event matchId eslesmedi");
      const payload = e.event && typeof e.event === "object" ? e.event : e;
      const eventId = String(e.id ?? e.eventId ?? payload._id ?? payload.id ?? "");
      if (!eventId) throw new Error("event id missing");
      const match = matchById.get(matchId);
      const briValue = e.bri ?? e.sportradarId ?? e.sportradar_id ?? payload.matchid ?? match?.bri ?? null;
      const bri = briValue == null ? null : Number(briValue);
      if (bri !== null && (!Number.isSafeInteger(bri) || (match?.bri != null && bri !== Number(match.bri)))) {
        throw new Error("event BRI match BRI ile uyusmuyor");
      }
      const collected = e.collectedAt ?? e.lastCollectedAt ?? e.firstCollectedAt ?? null;
      const minuteValue = e.minute ?? payload.minute ?? payload.time;
      const r = await client.query(
        `INSERT INTO events(id,match_id,bri,event_type,minute,period,provider,collected_at,first_collected_at,last_collected_at,payload)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT(id) DO NOTHING RETURNING id`,
        [eventId, matchId, bri, payload.type ?? payload.eventType ?? null,
         Number.isFinite(Number(minuteValue)) ? Number(minuteValue) : null,
         Number.isFinite(Number(e.period ?? payload.period)) ? Number(e.period ?? payload.period) : null,
         e.provider ?? payload.provider ?? null, collected,
         e.firstCollectedAt ?? collected, e.lastCollectedAt ?? collected, json(payload)]
      );
      resolvedEvents.set(eventId, matchId);
      return r.rowCount > 0;
    });
  }

  for (const v of stores.eventVersions) {
    await rowSavepoint("eventVersions", v.key ?? v.versionKey, v, async () => {
      const eventId = getVersionEventId(v);
      if (!eventId) throw new Error("version event id (_id/eventId/key) missing");
      const explicit = v.iddaaMatchId ?? v.iddaa_match_id;
      const matchId = resolvedEvents.get(eventId) ?? resolveMatch(explicit ?? v.matchId, explicit);
      if (!matchId) throw new Error("eventVersion matchId eslesmedi");
      const payload = v.event && typeof v.event === "object" ? v.event : v;
      const match = matchById.get(matchId);
      const briValue = v.bri ?? v.sportradarId ?? v.sportradar_id ?? payload.matchid ?? match?.bri ?? null;
      const bri = briValue == null ? null : Number(briValue);
      if (bri !== null && (!Number.isSafeInteger(bri) || (match?.bri != null && bri !== Number(match.bri)))) {
        throw new Error("eventVersion BRI match BRI ile uyusmuyor");
      }

      const existingEvent = await client.query("SELECT match_id FROM events WHERE id=$1", [eventId]);
      if (!existingEvent.rowCount) {
        const collected = v.collectedAt ?? v.firstCollectedAt ?? v.lastCollectedAt ?? null;
        const minuteValue = v.minute ?? payload.minute ?? payload.time;
        await client.query(
          `INSERT INTO events(id,match_id,bri,event_type,minute,period,provider,collected_at,first_collected_at,last_collected_at,payload)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
          [eventId, matchId, bri, payload.type ?? payload.eventType ?? null,
           Number.isFinite(Number(minuteValue)) ? Number(minuteValue) : null,
           Number.isFinite(Number(payload.period)) ? Number(payload.period) : null,
           payload.provider ?? null, collected, v.firstCollectedAt ?? collected,
           v.lastCollectedAt ?? collected, json(payload)]
        );
        report.inserted.events = (report.inserted.events || 0) + 1;
      } else if (String(existingEvent.rows[0].match_id) !== String(matchId)) {
        throw new Error("eventId baska bir maca bagli; otomatik degistirilmedi");
      }

      const key = String(v.key ?? v.versionKey ?? importKey(v));
      const collectedAt = v.collectedAt ?? v.firstCollectedAt ?? v.lastCollectedAt;
      if (!collectedAt) throw new Error("eventVersion collectedAt missing");
      const r = await client.query(
        `INSERT INTO event_versions(key,event_id,match_id,collected_at,payload)
         VALUES($1,$2,$3,$4,$5::jsonb)
         ON CONFLICT(key) DO NOTHING RETURNING key`,
        [key, eventId, matchId, collectedAt, json(payload)]
      );
      return r.rowCount > 0;
    });
  }

  for (const p of stores.polls) {
    await rowSavepoint("polls", p.id, p, async () => {
      const key = importKey(p);
      const completedAt = p.completedAt ?? p.completed_at ?? p.collectedAt ?? null;
      const r = await client.query(
        `INSERT INTO polls(import_key,poll_type,started_at,completed_at,payload)
         VALUES($1,$2,$3,$4,$5::jsonb)
         ON CONFLICT(import_key) DO NOTHING RETURNING id`,
        [key, p.type ?? p.pollType ?? null, p.startedAt ?? p.started_at ?? p.collectedAt ?? null, completedAt, json(p)]
      );
      return r.rowCount > 0;
    });
  }

  await client.query("COMMIT");
  report.finishedAt = new Date().toISOString();
  const reportPath = path.resolve("data", "migration-report-" + report.finishedAt.replace(/[:.]/g, "-") + ".json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
  console.log("[MIGRATION_REPORT]", reportPath);
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  console.error("[MIGRATION_ABORTED]", error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}

