import "dotenv/config";
import QueryStream from "pg-query-stream";
import { pool } from "../src/db/pool.js";

const BATCH_SIZE = 500;
const MAX_COLS = 16384;
const TZ = "Europe/Istanbul";

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

function localParts(value) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;

  const p = Object.fromEntries(
    dateTimeFormatter.formatToParts(d).map(x => [x.type, x.value])
  );

  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minute: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`,
    label: `${p.hour}:${p.minute}`,
    timestamp: d.getTime()
  };
}

function parseMinute(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function getBucket(row) {
  const state = row.state || {};

  if (row.phase === "live") {
    const minute = parseMinute(row.match_minute ?? state.minute);
    if (minute === null) return null;

    return {
      bucket: `LIVE|${minute}`,
      sortTime: Number.MAX_SAFE_INTEGER / 2 + minute,
      label: `DK${minute}`,
      live: true
    };
  }

  const parts = localParts(row.captured_at);
  if (!parts) return null;

  return {
    bucket: `PRE|${parts.minute}`,
    sortTime: parts.timestamp,
    label: parts.label,
    live: false,
    date: parts.date
  };
}

async function main() {
  const groups = new Map();
  const dateSet = new Set();

  let currentMatchId = null;
  let currentSequences = new Map();

  let scanned = 0;
  let usable = 0;
  let skipped = 0;

  const client = await pool.connect();
  let stream;

  try {
    const sql = `
      SELECT p.match_id, p.captured_at, p.phase,
             p.match_minute, p.state
      FROM match_archive_points p
      ORDER BY p.match_id, p.captured_at, p.id
    `;

    stream = client.query(
      new QueryStream(sql, [], { batchSize: BATCH_SIZE })
    );

    for await (const row of stream) {
      scanned++;

      const id = String(row.match_id);

      if (id !== currentMatchId) {
        currentMatchId = id;
        currentSequences = new Map();
      }

      const info = getBucket(row);

      if (!info) {
        skipped++;
        continue;
      }

      usable++;

      if (info.date) dateSet.add(info.date);

      const sequence = (currentSequences.get(info.bucket) || 0) + 1;
      currentSequences.set(info.bucket, sequence);

      const key = `${info.bucket}|${sequence}`;

      if (!groups.has(key)) {
        groups.set(key, {
          bucket: info.bucket,
          sequence,
          sortTime: info.sortTime,
          live: info.live
        });
      }

      if (scanned % 50000 === 0) {
        console.log("[TARAMA]", scanned, "kayıt");
      }
    }

    const ordered = [...groups.values()].sort((a, b) => {
      if (a.live !== b.live) return a.live ? 1 : -1;
      if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
      return a.sequence - b.sequence;
    });

    const totalColumns = 9 + ordered.length * 26;

    console.log("\n========== GRUP KEŞİF TESTİ ==========");
    console.log("Taranan kayıt:", scanned);
    console.log("Kullanılabilir kayıt:", usable);
    console.log("Atlanan kayıt:", skipped);
    console.log("Farklı tarih:", dateSet.size);
    console.log("Zaman grubu:", ordered.length);
    console.log("Toplam Excel sütunu:", totalColumns);
    console.log("Excel sütun sınırı:", MAX_COLS);
    console.log("Sütun sınırı durumu:", totalColumns <= MAX_COLS ? "OK" : "AŞILDI");

    console.log("\nİlk 10 grup:");
    console.table(ordered.slice(0, 10));

    console.log("\nSon 10 grup:");
    console.table(ordered.slice(-10));

    if (totalColumns > MAX_COLS) {
      throw new Error("Excel sütun sınırı aşılıyor.");
    }

    console.log("\nGROUP DISCOVERY TEST OK");
  } finally {
    if (stream && !stream.destroyed) stream.destroy();
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("[TEST HATA]", error);
  process.exitCode = 1;
});
