import { pool } from "../db/pool.js";
import { saveTimelineEvent } from "../core/saveTimelineEvent.js";
import {
  getSportradarToken,
  waitForCapturedTimelineResponses,
  drainCapturedTimelineResponses,
  triggerTimelineCapture,
  captureLiveTimelineResponses
} from "../providers/sportradarTokenProvider.js";

async function persistDomScore(matchId, score) {
  const normalized = String(score || "").trim();
  if (!/^\d{1,2}-\d{1,2}$/.test(normalized)) return false;
  const result = await pool.query(
    "UPDATE matches SET score=$2 WHERE id=$1 AND score IS DISTINCT FROM $2",
    [String(matchId), normalized]
  );
  if (result.rowCount) {
    console.log("[SCORE DOM] Skor kaydedildi:", JSON.stringify({ matchId, score: normalized }));
    return true;
  }
  return false;
}

export const timelineState = {
  running: false,
  busy: false,
  rounds: 0,
  lastMatches: 0, // geriye uyumluluk: DB'deki BRI'li maç sayısı
  lastDbMatches: 0,
  lastPageMatches: null,
  lastProcessed: 0,
  lastSuccess: 0,
  lastEvents: 0,
  lastSaved: 0,
  lastErrors: 0,
  lastSelectorErrors: 0,
  lastFetchErrors: 0,
  lastSaveErrors: 0,
  lastRejected: 0,
  lastError: null,
  lastAt: null,
  lastDurationMs: 0
};

/**
 * Tek turda İddaa sayfasının kendi ürettiği timeline yanıtını yakalar.
 * Bu aşama bilerek yalnızca sayfanın açtığı ilk maçı işler; toplu tarama
 * ancak tek maçın BRI/maç eşleşmesi ve SQL kaydı doğrulandıktan sonra eklenir.
 */
export async function runTimelineRound(options = {}) {
  if (timelineState.busy) {
    return { ok: false, skipped: true, reason: "Zaten çalışıyor" };
  }

  timelineState.busy = true;
  const started = new Date();
  const startedAt = started.toISOString();
  let success = 0;
  let received = 0;
  let saved = 0;
  let rejected = 0;
  let errors = 0;
  let processed = 0;

  try {
    const { rows: matches } = await pool.query(
      `SELECT id, bri, home, away
       FROM matches
       WHERE bri IS NOT NULL AND bri > 0`
    );
    timelineState.lastMatches = matches.length;
    timelineState.lastDbMatches = matches.length;
    timelineState.lastPageMatches = null;
    timelineState.lastProcessed = 0;

    const briToMatch = new Map(matches.map(match => [String(match.bri), match]));

    // Önceki turdan kalmış yanıtları kullanma.
    drainCapturedTimelineResponses();

    console.log("[TIMELINE] Tarayıcı oturumu hazırlanıyor...");
    await getSportradarToken();

    let captures = await waitForCapturedTimelineResponses(
      Math.min(Math.max(Number(options.waitMs) || 15000, 1000), 30000)
    );

    // Mevcut oturumda yeni yanıt yoksa aynı sayfada sayaç yeniden tetiklenir.
    if (!captures.length) {
      await triggerTimelineCapture();
      captures = await waitForCapturedTimelineResponses(
        Math.min(Math.max(Number(options.retryWaitMs) || 15000, 1000), 30000)
      );
    }

    if (!captures.length) {
      throw new Error("Tarayıcıdan başarılı match_timelinedelta yanıtı yakalanamadı.");
    }

    for (const capture of captures) {
      const bri = String(capture.bri);
      if (processed > 0) break;

      const match = briToMatch.get(bri);
      if (!match) {
        errors++;
        console.warn("[TIMELINE] BRI veritabanında eşleşmedi:", bri);
        continue;
      }

      const doc = capture.json?.doc?.[0];
      const events = doc?.data?.events;
      if (doc?.event !== "match_timelinedelta" || !Array.isArray(events)) {
        errors++;
        console.warn("[TIMELINE] Beklenmeyen yanıt şeması:", bri);
        continue;
      }

      if (capture.score) {
        try {
          await persistDomScore(match.id, capture.score);
        } catch (scoreError) {
          errors++;
          console.warn("[SCORE DOM] Skor SQL kaydı başarısız:", JSON.stringify({
            matchId: match.id, score: capture.score, error: scoreError.message
          }));
        }
      }

      processed++;
      received += events.length;
      const collectedAt = capture.capturedAt || new Date().toISOString();

      console.log("[TIMELINE] Eşleşen maç:", JSON.stringify({
        id: match.id,
        bri,
        home: match.home,
        away: match.away,
        events: events.length
      }));

      for (const event of events) {
        try {
          const result = await saveTimelineEvent(match.id, event, collectedAt, bri);
          if (result.saved) saved++;
          else {
            rejected++;
            console.warn("[TIMELINE] Olay reddedildi:", result.reason || "identity validation");
          }
        } catch (error) {
          errors++;
          console.error("[TIMELINE] Olay SQL kayıt hatası:", error.message);
        }
      }
      success++;
    }

    const durationMs = Date.now() - started.getTime();
    const payload = {
      totalMatches: matches.length,
      processed,
      success,
      eventsReceived: received,
      eventsSaved: saved,
      rejected,
      errors,
      source: "playwright-browser-response",
      durationMs
    };

    await pool.query(
      `INSERT INTO polls (poll_type, started_at, completed_at, payload)
       VALUES ($1, $2, NOW(), $3::jsonb)`,
      ["timeline", startedAt, JSON.stringify(payload)]
    );

    timelineState.rounds++;
    Object.assign(timelineState, {
      lastDbMatches: matches.length,
      lastPageMatches: null,
      lastProcessed: processed,
      lastSuccess: success,
      lastEvents: received,
      lastSaved: saved,
      lastErrors: errors + rejected,
      lastError: errors || rejected
        ? (errors + " hata, " + rejected + " reddedilen olay")
        : null,
      lastAt: new Date().toISOString(),
      lastDurationMs: durationMs
    });

    console.log(
      "[TIMELINE TURU " + timelineState.rounds + "]" +
      " | DB maç: " + matches.length +
      " | İşlenen BRI: " + processed +
      " | Başarılı: " + success +
      " | Gelen olay: " + received +
      " | Kaydedilen: " + saved +
      " | Reddedilen: " + rejected +
      " | Hata: " + errors +
      " | Süre: " + durationMs + "ms"
    );

    return { ok: errors === 0 && rejected === 0, ...payload };
  } catch (error) {
    const durationMs = Date.now() - started.getTime();
    timelineState.lastError = error.message;
    timelineState.lastDurationMs = durationMs;
    timelineState.lastErrors = errors + 1;

    try {
      await pool.query(
        `INSERT INTO polls (poll_type, started_at, completed_at, payload)
         VALUES ($1, $2, NOW(), $3::jsonb)`,
        ["timeline_error", startedAt, JSON.stringify({
          error: error.message,
          source: "playwright-browser-response",
          durationMs
        })]
      );
    } catch (pollError) {
      console.error("[TIMELINE] Hata poll kaydı yazılamadı:", pollError.message);
    }

    console.error("[TIMELINE TUR HATASI]", error.message);
    return { ok: false, error: error.message, durationMs };
  } finally {
    timelineState.busy = false;
  }
}


/**
 * Tek seferlik tam canlı-liste taraması.
 * Yalnızca İddaa'nın o anda sunduğu maçları tarar; DB'deki tarihsel BRI
 * kayıtlarını, sayfada bulunmayan maçları doğrudan endpoint ile çağırmaz.
 */
export async function runTimelineRoundFull(options = {}) {
  if (timelineState.busy) {
    return { ok: false, skipped: true, reason: "Zaten çalışıyor" };
  }

  timelineState.busy = true;
  const started = new Date();
  const startedAt = started.toISOString();
  let processed = 0;
  let success = 0;
  let received = 0;
  let saved = 0;
  let rejected = 0;
  let errors = 0;
  let selectorErrors = 0;
  let fetchErrors = 0;
  let saveErrors = 0;

  try {
    const { rows: matches } = await pool.query(
      `SELECT id, bri, home, away
       FROM matches
       WHERE bri IS NOT NULL AND bri > 0`
    );
    const briToMatch = new Map(matches.map(match => [String(match.bri), match]));

    console.log("[TIMELINE FULL] Canlı futbol listesi taranıyor...");
    const scan = await captureLiveTimelineResponses({
      maxMatches: options.maxMatches || 100,
      maxScrolls: options.maxScrolls || 30,
      responseTimeoutMs: options.responseTimeoutMs || 12000,
      scrollDelayMs: options.scrollDelayMs || 900,
      clickDelayMs: options.clickDelayMs ?? 800
    });

    errors += scan.failed.length;
    fetchErrors += scan.failed.filter(item => item.kind === "fetch").length;
    selectorErrors += scan.failed.filter(item => item.kind === "selector").length;

    for (const capture of scan.captures) {
      const bri = String(capture.bri);
      const match = briToMatch.get(bri);

      if (!match) {
        errors++;
        console.warn("[TIMELINE FULL] BRI DB'de yok:", bri);
        continue;
      }
      if (capture.matchId && String(match.id) !== String(capture.matchId)) {
        errors++;
        console.warn("[TIMELINE FULL] Maç ID / BRI uyuşmazlığı:", JSON.stringify({
          responseMatchId: capture.matchId,
          dbMatchId: match.id,
          bri
        }));
        continue;
      }

      const doc = capture.json?.doc?.[0];
      const events = doc?.data?.events;
      if (doc?.event !== "match_timelinedelta" || !Array.isArray(events)) {
        errors++;
        console.warn("[TIMELINE FULL] Yanıt şeması geçersiz:", bri);
        continue;
      }

      if (capture.score) {
        try {
          await persistDomScore(match.id, capture.score);
        } catch (scoreError) {
          errors++;
          console.warn("[SCORE DOM] Skor SQL kaydı başarısız:", JSON.stringify({
            matchId: match.id, score: capture.score, error: scoreError.message
          }));
        }
      }

      processed++;
      received += events.length;
      const collectedAt = capture.capturedAt || new Date().toISOString();

      console.log("[TIMELINE FULL] Maç eşleşti:", JSON.stringify({
        id: match.id,
        bri,
        home: match.home,
        away: match.away,
        events: events.length
      }));

      let matchHadError = false;
      for (const event of events) {
        try {
          const result = await saveTimelineEvent(match.id, event, collectedAt, bri);
          if (result.saved) saved++;
          else {
            rejected++;
            matchHadError = true;
            console.warn("[TIMELINE FULL] Olay reddedildi:", result.reason || "identity validation");
          }
        } catch (error) {
          errors++;
          saveErrors++;
          matchHadError = true;
          console.error("[TIMELINE SAVE HATA] Maç:", match.home + " - " + match.away, JSON.stringify({
            id: match.id,
            bri,
            error: error.message
          }));
        }
      }
      if (!matchHadError) success++;
    }

    const durationMs = Date.now() - started.getTime();
    const payload = {
      dbMatchesWithBri: matches.length,
      pageMatchCount: scan.pageMatchCount,
      attemptedMatches: scan.attemptedMatches,
      processed,
      success,
      eventsReceived: received,
      eventsSaved: saved,
      rejected,
      errors,
      selectorErrors,
      fetchErrors,
      saveErrors,
      failedMatches: scan.failed.length,
      scrolls: scan.scrolls,
      source: scan.source,
      durationMs
    };

    await pool.query(
      `INSERT INTO polls (poll_type, started_at, completed_at, payload)
       VALUES ($1, $2, NOW(), $3::jsonb)`,
      ["timeline_full", startedAt, JSON.stringify(payload)]
    );

    timelineState.rounds++;
    Object.assign(timelineState, {
      lastMatches: matches.length, // geriye uyumluluk
      lastDbMatches: matches.length,
      lastPageMatches: scan.pageMatchCount,
      lastProcessed: processed,
      lastSuccess: success,
      lastEvents: received,
      lastSaved: saved,
      lastErrors: errors + rejected,
      lastSelectorErrors: selectorErrors,
      lastFetchErrors: fetchErrors,
      lastSaveErrors: saveErrors,
      lastRejected: rejected,
      lastError: errors || rejected
        ? (errors + " hata, " + rejected + " reddedilen olay" +
          (scan.failed.length ? "; tarama hataları: " + scan.failed.map(x =>
            (x.home || "?") + " - " + (x.away || "?") + ": " + x.error
          ).join(" | ") : ""))
        : null,
      lastAt: new Date().toISOString(),
      lastDurationMs: durationMs
    });

    console.log("[TIMELINE FULL SONUÇ]", JSON.stringify(payload));
    return { ok: errors === 0 && rejected === 0 && scan.failed.length === 0, ...payload };
  } catch (error) {
    const durationMs = Date.now() - started.getTime();
    timelineState.lastError = error.message;
    timelineState.lastDurationMs = durationMs;
    timelineState.lastErrors = errors + 1;
    timelineState.lastSelectorErrors = error.kind === "selector" ? 1 : 0;
    timelineState.lastFetchErrors = error.kind === "fetch" ? 1 : 0;
    timelineState.lastSaveErrors = saveErrors;
    timelineState.lastRejected = rejected;

    try {
      await pool.query(
        `INSERT INTO polls (poll_type, started_at, completed_at, payload)
         VALUES ($1, $2, NOW(), $3::jsonb)`,
        ["timeline_full_error", startedAt, JSON.stringify({
          error: error.message,
          source: "playwright-browser-response",
          durationMs
        })]
      );
    } catch (pollError) {
      console.error("[TIMELINE FULL] Hata poll kaydı yazılamadı:", pollError.message);
    }

    console.error("[TIMELINE FULL HATA]", error.message);
    return { ok: false, error: error.message, durationMs };
  } finally {
    timelineState.busy = false;
  }
}
