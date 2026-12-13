import { runTimelineRoundFull, timelineState } from "./timelineRound.js";

const INTERVAL_MS = 60_000;
let timer = null;
let running = false;

async function tick() {
  if (!running) return;

  try {
    const result = await runTimelineRoundFull({
      maxMatches: 100,
      maxScrolls: 40,
      responseTimeoutMs: 12000,
      scrollDelayMs: 900,
      clickDelayMs: 800
    });
    console.log("[TIMELINE LOOP] Tur tamamlandı:", JSON.stringify({
      ok: result.ok,
      processed: result.processed || 0,
      eventsSaved: result.eventsSaved || 0,
      errors: result.errors || 0,
      durationMs: result.durationMs || 0
    }));
  } catch (error) {
    timelineState.lastError = error.message;
    console.error("[TIMELINE LOOP] Tur hatası:", error.message);
  }

  // 60 saniyelik bekleme tur bittikten sonra başlar; turlar çakışmaz.
  if (running) timer = setTimeout(tick, INTERVAL_MS);
}

export function startTimelineLoop() {
  if (running) {
    console.warn("[TIMELINE LOOP] Döngü zaten çalışıyor.");
    return false;
  }
  running = true;
  timelineState.running = true;
  console.log("[TIMELINE LOOP] Döngü başladı (tur bitiminden sonra 60 sn).");
  void tick();
  return true;
}

export function stopTimelineLoop() {
  running = false;
  timelineState.running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  console.log("[TIMELINE LOOP] Döngü durduruldu; devam eden tur varsa tamamlanacak.");
  return true;
}

export function timelineStatus() {
  return {
    ...timelineState,
    intervalMs: INTERVAL_MS,
    scheduling: "60s-after-completion",
    timerScheduled: Boolean(timer)
  };
}
