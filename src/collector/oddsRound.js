import { fetchIddaaJson } from "../providers/iddaaProxyClient.js";
import { saveMatch } from "../core/saveMatch.js";
import { pool } from "../db/pool.js";
import { saveHorizontalArchivePoints } from "./horizontalArchive.js";

export const oddsState = {
  running: false, busy: false, rounds: 0,
  lastMatches: 0, lastScore: 0, lastMarket: 0, lastSaved: 0,
  lastSnapshots: 0, lastErrors: 0, lastError: null, lastAt: null,
  lastDurationMs: 0,
  lastType0Matches: 0, lastType1Matches: 0, lastLiveMatches: 0
};

const EVENTS_TYPE0 = "/sportsbook/events?st=1&type=0&version=0";
const EVENTS_TYPE1 = "/sportsbook/events?st=1&type=1&version=0";

async function fetchEvents(path, label) {
  const response = await fetchIddaaJson(path, { timeoutMs: 30000 });
  if (response?.isSuccess !== true || !Array.isArray(response?.data?.events)) {
    throw new Error(`Ä°ddaa ${label} yanÄ±tÄ± beklenen data.events yapÄ±sÄ±nda deÄŸil.`);
  }
  return response.data;
}

function marketCount(match) {
  return Array.isArray(match?.m) ? match.m.length : 0;
}

function mergeEventFeeds(type0Data, type1Data) {
  const matchMap = new Map();
  const scoreMap0 = type0Data.sc && typeof type0Data.sc === "object" ? type0Data.sc : {};
  const scoreMap1 = type1Data.sc && typeof type1Data.sc === "object" ? type1Data.sc : {};

  for (const match of type0Data.events) {
    if (Number(match.sid) !== 1 || match.i == null) continue;
    const id = String(match.i);
    matchMap.set(id, {
      match,
      score: scoreMap0[id] ?? null,
      source: "type0",
      liveMatch: null
    });
  }

  for (const match of type1Data.events) {
    if (Number(match.sid) !== 1 || match.i == null) continue;
    const id = String(match.i);
    const current = matchMap.get(id);
    const useType1Markets = !current || marketCount(match) > marketCount(current.match);
    const selectedMatch = useType1Markets ? match : current.match;
    const liveMatch = [1, 2].includes(Number(match.s)) ? match : current?.liveMatch ?? null;

    matchMap.set(id, {
      match: liveMatch
        ? { ...selectedMatch, s: liveMatch.s, bri: liveMatch.bri ?? selectedMatch.bri }
        : selectedMatch,
      score: scoreMap1[id] ?? current?.score ?? null,
      source: current ? (useType1Markets ? "type1" : "type0") : "type1",
      liveMatch
    });
  }

  return {
    matchMap,
    type0Count: type0Data.events.filter(m => Number(m.sid) === 1 && m.i != null).length,
    type1Count: type1Data.events.filter(m => Number(m.sid) === 1 && m.i != null).length,
    liveMatchIds: [...new Set(type1Data.events
      .filter(m => Number(m.sid) === 1 && m.i != null && [1, 2].includes(Number(m.s)))
      .map(m => String(m.i)))]
  };
}

export async function runOddsRound() {
  if (oddsState.busy) return { ok: false, skipped: true, reason: "Zaten Ã§alÄ±ÅŸÄ±yor" };
  oddsState.busy = true;
  const started = new Date();
  const collectedAt = started.toISOString();
  let saved = 0, scoreCount = 0, marketCountMatches = 0, snapshots = 0, errors = 0;
  const archiveEntries = [];

  try {
    // Ä°ki feed de zorunlu: eksik bir feed ile canlÄ± durum/market kapsamÄ± karÄ±ÅŸmasÄ±n.
    const [type0Data, type1Data] = await Promise.all([
      fetchEvents(EVENTS_TYPE0, "type=0"),
      fetchEvents(EVENTS_TYPE1, "type=1")
    ]);

    const merged = mergeEventFeeds(type0Data, type1Data);
    const { matchMap, liveMatchIds } = merged;

    for (const [id, entry] of matchMap) {
      const { match: source, score: scoreData, source: feedSource } = entry;
      const markets = Array.isArray(source.m) ? source.m : [];
      if (scoreData) scoreCount++;
      if (markets.length) marketCountMatches++;

      const match = {
        id,
        // BRI yalnızca doğrulanmış canlı maçlarda tutulur; maç önü feed'inde
        // bri alanı başka event kayıtlarıyla çakışabildiğinden unique index korunur.
        bri: entry.liveMatch && Number.isSafeInteger(Number(entry.liveMatch.bri)) &&
          Number(entry.liveMatch.bri) > 0 ? Number(entry.liveMatch.bri) : null,
        home: source.hn ?? null,
        away: source.an ?? null,
        competition: source.ci == null ? null : String(source.ci),
        status: source.s == null ? null : String(source.s),
        minute: scoreData?.min ?? null,
        // Skor formatÄ± doÄŸrulanana kadar score NULL; ham skor nesnesi raw iÃ§inde korunur.
        score: null,
        startsAt: Number.isFinite(Number(source.d)) && Number(source.d) > 0
          ? new Date(Number(source.d) * 1000).toISOString() : null,
        odds: markets,
        sourceScore: scoreData,
        source,
        feedSource: entry.liveMatch ? `${feedSource}+type1-live` : feedSource
      };

      try {
        await saveMatch(match);
        saved++;
        archiveEntries.push({ id, markets, live: Boolean(entry.liveMatch) });
      } catch (error) {
        errors++;
        console.error("[ODDS] KayÄ±t hatasÄ±:", id, source.hn, "-", source.an, error.message);
      }
    }

    // YalnÄ±zca type=1 iÃ§indeki aÃ§Ä±kÃ§a canlÄ± (s=1 veya s=2) maÃ§lara gÃ¶re temizlik.
    // type=0 aÄŸÄ±rlÄ±klÄ± olarak maÃ§ Ã¶nÃ¼ kayÄ±tlarÄ± iÃ§erdiÄŸinden bu listeye dahil edilmez.
    const archiveResult = await saveHorizontalArchivePoints(archiveEntries, collectedAt);
    snapshots = archiveResult.oddsSnapshots;

    let deactivated = 0;
    if (liveMatchIds.length > 0) {
      const cleanup = await pool.query(
        `UPDATE matches
         SET status = '0'
         WHERE status IN ('1', '2')
           AND NOT (id = ANY($1::text[]))`,
        [liveMatchIds]
      );
      deactivated = cleanup.rowCount;
      console.log(`[ODDS TEMÄ°ZLÄ°K] ${liveMatchIds.length} canlÄ± maÃ§ doÄŸrulandÄ±, ${deactivated} eski maÃ§ pasife alÄ±ndÄ±.`);
    } else {
      console.warn("[ODDS TEMÄ°ZLÄ°K] type=1 yanÄ±tÄ±nda doÄŸrulanmÄ±ÅŸ canlÄ± maÃ§ yok; yanlÄ±ÅŸ pasifleÅŸtirmeyi Ã¶nlemek iÃ§in temizlik atlandÄ±.");
    }

    const durationMs = Date.now() - started.getTime();
    const payload = {
      totalFootball: matchMap.size,
      type0Matches: merged.type0Count,
      type1Matches: merged.type1Count,
      liveMatches: liveMatchIds.length,
      deactivated,
      scoreRecords: scoreCount,
      marketMatches: marketCountMatches,
      saved,
      snapshots,
      archivePoints: archiveResult.inserted,
      archiveMatchesChanged: archiveResult.changed,
      oddsChangedMatches: archiveResult.oddsChangedMatches ?? 0,
      errors,
      version: { type0: type0Data.version ?? null, type1: type1Data.version ?? null },
      durationMs
    };

    await pool.query(
      `INSERT INTO polls (poll_type,started_at,completed_at,payload)
       VALUES ($1,$2,NOW(),$3::jsonb)`,
      ["odds", started.toISOString(), JSON.stringify(payload)]
    );

    oddsState.rounds++;
    Object.assign(oddsState, {
      lastMatches: matchMap.size,
      lastScore: scoreCount,
      lastMarket: marketCountMatches,
      lastSaved: saved,
      lastSnapshots: snapshots,
      lastArchivePoints: archiveResult.inserted,
      lastErrors: errors,
      lastError: errors ? `${errors} maÃ§ kaydedilemedi` : null,
      lastAt: collectedAt,
      lastDurationMs: durationMs,
      lastType0Matches: merged.type0Count,
      lastType1Matches: merged.type1Count,
      lastLiveMatches: liveMatchIds.length
    });

    console.log(
      `[ODDS TURU ${oddsState.rounds}] | type0: ${merged.type0Count} | type1: ${merged.type1Count} | ` +
      `BirleÅŸik: ${matchMap.size} | CanlÄ±: ${liveMatchIds.length} | Skor verisi: ${scoreCount} | ` +
      `Marketli: ${marketCountMatches} | Kaydedilen: ${saved} | Snapshot: ${snapshots} | ` +
      `Hata: ${errors} | SÃ¼re: ${durationMs}ms`
    );
    return { ok: errors === 0, ...payload };
  } catch (error) {
    oddsState.lastError = error.message;
    const durationMs = Date.now() - started.getTime();
    try {
      await pool.query(
        `INSERT INTO polls (poll_type,started_at,completed_at,payload)
         VALUES ($1,$2,NOW(),$3::jsonb)`,
        ["odds_error", started.toISOString(), JSON.stringify({ error: error.message, durationMs })]
      );
    } catch (pollError) {
      console.error("[ODDS] Hata poll kaydÄ± yazÄ±lamadÄ±:", pollError.message);
    }
    console.error("[ODDS TUR HATASI]", error.message);
    return { ok: false, error: error.message, durationMs };
  } finally {
    oddsState.busy = false;
  }
}

