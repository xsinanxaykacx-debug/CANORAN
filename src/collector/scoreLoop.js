import { runScoreRound, scoreState } from "./scoreRound.js";

const INTERVAL_MS = 15000;
let timer = null;
let running = false;

async function tick() {
  if (!running) return;
  const tickStarted = Date.now();
  try {
    const result = await runScoreRound({ maxScrolls: 60, scrollDelayMs: 250 });
    console.log("[SKOR LOOP] Tur tamamlandı:", JSON.stringify({
      ok: result.ok,
      rowsRead: result.rowsRead || 0,
      updated: result.updated || 0,
      skipped: result.skipped || 0,
      errors: result.errors || 0,
      durationMs: result.durationMs || 0
    }));
  } catch (error) {
    scoreState.lastError = error.message;
    console.error("[SKOR LOOP] Tur hatası:", error.message);
  }
  // Başlangıçtan başlangıca 15 saniye; tur uzarsa eşzamanlı ikinci tur açılmaz.
  if (running) timer = setTimeout(tick, Math.max(0, INTERVAL_MS - (Date.now() - tickStarted)));
}

export function startScoreLoop() {
  if (running) return false;
  running = true;
  scoreState.running = true;
  console.log("[SKOR LOOP] Döngü başladı (15 sn başlangıç aralığı, çakışmasız).");
  void tick();
  return true;
}

export function stopScoreLoop() {
  running = false;
  scoreState.running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  return true;
}

export function scoreStatus() {
  return { ...scoreState, intervalMs: INTERVAL_MS, scheduling: "15s-start-to-start" };
}

export function scanScoreOnce() {
  return runScoreRound();
}
