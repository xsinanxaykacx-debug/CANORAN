import { chromium } from "playwright";
import { pool } from "../db/pool.js";
const TARGET_URL = "https://www.iddaa.com/program/canli/futbol";
const ROW_SELECTOR = '[data-comp="match-group-item"]';
const SCORE_SELECTOR = ".i_sw__bJBXP > span > i";

export const scoreState = {
  running: false,
  busy: false,
  rounds: 0,
  lastRows: 0,
  lastMatched: 0,
  lastUpdated: 0,
  lastSkipped: 0,
  lastErrors: 0,
  lastError: null,
  lastAt: null,
  lastDurationMs: 0
};

function normalizeScore(values) {
  if (!Array.isArray(values) || values.length < 2) return null;
  const home = String(values[0] ?? "").trim();
  const away = String(values[1] ?? "").trim();
  if (!/^\d{1,2}$/.test(home) || !/^\d{1,2}$/.test(away)) return null;
  return home + "-" + away;
}

// CanlÄ± satÄ±rlarÄ±n HTML'inde ID attribute/href yok.
// React'in satÄ±ra baÄŸladÄ±ÄŸÄ± eventId/event.i deÄŸerini okur; skor ise yalnÄ±zca DOM'dan alÄ±nÄ±r.
function readBoundMatchId(row) {
  const propsKey = Object.keys(row).find(key => key.startsWith("__reactProps$"));
  const props = propsKey ? row[propsKey] : null;
  if (!props) return null;

  const seen = new Set();
  const stack = [props];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) stack.push(item);
      continue;
    }
    const direct = value.eventId ?? value.event?.i;
    if (direct != null && /^\d+$/.test(String(direct))) return String(direct);
    for (const key of Object.keys(value)) {
      if (key === "_owner" || key === "return" || key === "child" || key === "sibling") continue;
      const child = value[key];
      if (child && typeof child === "object") stack.push(child);
    }
  }
  return null;
}

export async function runScoreRound(options = {}) {
  if (scoreState.busy) return { ok: false, skipped: true, reason: "Zaten Ã§alÄ±ÅŸÄ±yor" };
  scoreState.busy = true;
  const started = Date.now();
  let rowsRead = 0;
  let matched = 0;
  let updated = 0;
  let skipped = 0;
  let errors = 0;
  let browser;
  const scoreChangedRows = [];

  try {
    browser = await chromium.launch({
      headless: process.env.SCOREROUND_HEADLESS !== "0",
      args: process.env.SCOREROUND_HEADLESS === "0"
        ? ["--window-position=-32000,-32000", "--window-size=1440,1000"]
        : []
    });
    const context = await browser.newContext({
      locale: "tr-TR",
      timezoneId: "Europe/Istanbul",
      viewport: { width: 1440, height: 1000 }
    });
    const page = await context.newPage();
    await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector(ROW_SELECTOR, { state: "visible", timeout: 30000 });
    await page.waitForSelector(ROW_SELECTOR + " " + SCORE_SELECTOR, {
      state: "attached",
      timeout: 15000
    }).catch(() => {});

    const maxScrolls = Math.min(Math.max(Number(options.maxScrolls) || 60, 1), 150);
    const scrollDelayMs = Math.min(Math.max(Number(options.scrollDelayMs) || 250, 100), 1500);
    const seen = new Map();
    let scrolls = 0;

    while (true) {
      const rows = page.locator(ROW_SELECTOR);
      const count = await rows.count();
      for (let i = 0; i < count; i++) {
        const row = rows.nth(i);
        try {
          const values = await row.locator(SCORE_SELECTOR).allTextContents();
          const score = normalizeScore(values);
          if (!score) {
            skipped++;
            continue;
          }
          const matchId = await row.evaluate(readBoundMatchId);
          if (!matchId) {
            skipped++;
            console.warn("[SKOR TURU] SatÄ±r ID'si bulunamadÄ±:", JSON.stringify({
              text: (await row.innerText()).slice(0, 100)
            }));
            continue;
          }
          seen.set(matchId, score);
        } catch (error) {
          errors++;
          console.warn("[SKOR TURU] SatÄ±r okunamadÄ±:", error.message);
        }
      }

      const moved = await page.evaluate(() => {
        const scroller = document.scrollingElement || document.documentElement;
        const before = scroller.scrollTop;
        scroller.scrollTop = Math.min(before + Math.round(window.innerHeight * 0.8), scroller.scrollHeight);
        return { before, after: scroller.scrollTop, height: scroller.scrollHeight };
      });
      if (moved.after <= moved.before || scrolls >= maxScrolls) break;
      scrolls++;
      await page.waitForTimeout(scrollDelayMs);
    }

    rowsRead = seen.size;
    for (const [matchId, score] of seen) {
      try {
        // YalnÄ±zca score sÃ¼tunu deÄŸiÅŸir. Skor yoksa veya format geÃ§ersizse UPDATE yapÄ±lmaz.
        const result = await pool.query(
          "UPDATE matches SET score=$1 WHERE id=$2 AND score IS DISTINCT FROM $1 RETURNING id,odds",
          [score, matchId]
        );
        if (result.rowCount) {
          matched++;
          updated++;
          scoreChangedRows.push({ id: result.rows[0].id, markets: Array.isArray(result.rows[0].odds) ? result.rows[0].odds : [] });
          console.log("[SKOR] " + matchId + ": " + score);
        } else {
          skipped++;
        }
      } catch (error) {
        errors++;
        console.error("[SKOR SQL HATA]", matchId, score, error.message);
      }
    }

    let archivePoints = 0;

const durationMs = Date.now() - started;
    const payload = { rowsRead, matched, updated, scoreChanged: scoreChangedRows.length, archivePoints, skipped, errors, scrolls, durationMs };
    scoreState.rounds++;
    Object.assign(scoreState, {
      lastRows: rowsRead,
      lastMatched: matched,
      lastUpdated: updated,
      lastSkipped: skipped,
      lastErrors: errors,
      lastError: errors ? errors + " satÄ±r/SQL hatasÄ±" : null,
      lastAt: new Date().toISOString(),
      lastDurationMs: durationMs
    });
    console.log("[SKOR TURU " + scoreState.rounds + "]", JSON.stringify(payload));
    return { ok: errors === 0, ...payload };
  } catch (error) {
    scoreState.lastError = error.message;
    scoreState.lastErrors = errors + 1;
    scoreState.lastDurationMs = Date.now() - started;
    console.error("[SKOR TURU HATA]", error.message);
    return { ok: false, error: error.message, durationMs: scoreState.lastDurationMs };
  } finally {
    if (browser) await browser.close().catch(() => {});
    scoreState.busy = false;
  }
}

