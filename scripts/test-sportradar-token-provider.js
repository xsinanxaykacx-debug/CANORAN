import {
  getSportradarToken,
  getSportradarTokenStatus,
  fetchSportradarTimeline,
  closeSportradarSession
} from "../src/providers/sportradarTokenProvider.js";

try {
  await getSportradarToken();
  const meta = getSportradarTokenStatus();
  console.log("[TEST] TOKEN:", meta.tokenLength, "karakter; BRI:", meta.bri);
  console.log("[TEST] OTURUM:", JSON.stringify(meta, null, 2));

  const json = await fetchSportradarTimeline(meta.bri);
  const events = json?.doc?.[0]?.data?.events;
  if (!Array.isArray(events)) throw new Error("Timeline events dizisi dönmedi.");
  console.log("[TEST] TIMELINE BAŞARILI:", JSON.stringify({
    bri: meta.bri,
    events: events.length,
    responseEvent: json?.doc?.[0]?.event ?? null
  }));
} catch (error) {
  console.error("[TEST] BAŞARISIZ:", error.message);
  process.exitCode = 1;
} finally {
  await closeSportradarSession();
}
