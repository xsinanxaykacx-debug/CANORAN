import { fetchIddaaEvents } from "../src/providers/iddaaProxyClient.js";

const events = await fetchIddaaEvents({ timeoutMs: 30000 });
console.log(JSON.stringify({
  ok: true,
  eventCount: events.length,
  sample: events.slice(0, 3).map(event => ({
    id: event.i,
    bri: event.bri,
    home: event.hn,
    away: event.an
  }))
}, null, 2));
