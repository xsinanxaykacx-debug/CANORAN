import { runOddsRound, oddsState } from "./oddsRound.js";
import { pool } from "../db/pool.js";

const LIVE_INTERVAL_MS = 15000;
const NEAR_INTERVAL_MS = 60000;
const FAR_INTERVAL_MS = 300000;
let timer = null;
let stopped = true;
let nextIntervalMs = LIVE_INTERVAL_MS;

async function chooseNextInterval() {
  if (oddsState.lastLiveMatches > 0) return LIVE_INTERVAL_MS;
  const result = await pool.query(
    "SELECT MIN(COALESCE(starts_at, NULLIF(raw->>'startsAt', '')::timestamptz)) AS next_start FROM matches WHERE status <> '1' AND COALESCE(starts_at, NULLIF(raw->>'startsAt', '')::timestamptz) >= NOW()"
  );
  const nextStart = result.rows[0]?.next_start;
  if (!nextStart) return FAR_INTERVAL_MS;
  const untilStart = new Date(nextStart).getTime() - Date.now();
  if (untilStart <= 60 * 60 * 1000) return LIVE_INTERVAL_MS;
  if (untilStart <= 6 * 60 * 60 * 1000) return NEAR_INTERVAL_MS;
  return FAR_INTERVAL_MS;
}

export function startOddsLoop() {
  if (!stopped) return false;
  stopped = false;
  oddsState.running = true;
  const tick = async () => {
    if (stopped) return;
    await runOddsRound();
    try { nextIntervalMs = await chooseNextInterval(); } catch (error) { nextIntervalMs = NEAR_INTERVAL_MS; console.warn("[ODDS SCHEDULE] Aralık hesaplanamadı:", error.message); }
    oddsState.nextIntervalMs = nextIntervalMs;
    if (!stopped) timer = setTimeout(tick, nextIntervalMs);
  };
  void tick();
  console.log("[ODDS] Döngü başladı (canlı 15 sn; 1 saat içi 15 sn; 1-6 saat 1 dk; 6 saatten uzak 5 dk).");
  return true;
}

export function stopOddsLoop() {
  stopped = true;
  oddsState.running = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

export function scanOddsOnce() { return runOddsRound(); }
export function oddsStatus() { return { ...oddsState, intervalMs: nextIntervalMs, intervalPolicy: { liveOrUnder1h: 15000, oneToSixHours: 60000, overSixHours: 300000 } }; }
