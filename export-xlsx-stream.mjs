import "dotenv/config";
import ExcelJS from "exceljs";
import QueryStream from "pg-query-stream";
import { pool } from "../src/db/pool.js";
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("exports");
const MAX_ROWS = 1048576;
const MAX_COLS = 16384;
const TZ = "Europe/Istanbul";
const BATCH_SIZE = 500;

const MARKET_HEADERS = [
  "MS 1", "MS X", "MS 2",
  "İY 1", "İY X", "İY 2",
  "KG Var", "KG Yok",
  "2.5 Alt", "2.5 Üst",
  "Dakika", "Skor",
  "Ev Korner", "Dep Korner",
  "Ev Sarı", "Dep Sarı",
  "Ev Kırmızı", "Dep Kırmızı",
  "Ev Kurtarış", "Dep Kurtarış",
  "Ev İsabetli Şut", "Dep İsabetli Şut",
  "Ev Asist", "Dep Asist",
  "Ev Faul", "Dep Faul"
];

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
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
    minute: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`,
    label: `${p.hour}:${p.minute}:${p.second}`,
    timestamp: d.getTime()
  };
}

function parseMinute(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function sheetName(value) {
  return String(value).replace(/[\\/*?:[\]]/g, "_").slice(0, 31);
}

function excelValue(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "bigint") return value.toString();
  return value;
}

function getOdds(state) {
  const odds = state?.odds || {};
  const ms = Array.isArray(odds.ms) ? odds.ms : [];
  const iy = Array.isArray(odds.iy) ? odds.iy : [];
  const kg = Array.isArray(odds.kg) ? odds.kg : [];
  const au = Array.isArray(odds.au25) ? odds.au25 : [];

  return [
    ...ms.slice(0, 3),
    ...iy.slice(0, 3),
    ...kg.slice(0, 2),
    ...au.slice(0, 2)
  ].map(v => v ?? null);
}

function getStats(state) {
  const stats = state?.stats || {};
  const home = stats.home || {};
  const away = stats.away || {};

  return [
    home.corners ?? null,
    away.corners ?? null,
    home.yellowCards ?? null,
    away.yellowCards ?? null,
    home.redCards ?? null,
    away.redCards ?? null,
    home.saves ?? null,
    away.saves ?? null,
    home.shotsOnTarget ?? null,
    away.shotsOnTarget ?? null,
    home.assists ?? null,
    away.assists ?? null,
    home.fouls ?? null,
    away.fouls ?? null
  ];
}

function getPointValues(row) {
  const state = row.state || {};

  return [
    ...getOdds(state),
    row.phase === "live"
      ? row.match_minute ?? state.minute ?? null
      : null,
    row.score ?? state.score ?? null,
    ...getStats(state)
  ];
}

async function* streamRows(sql, params = []) {
  const client = await pool.connect();
  let stream;

  try {
    stream = client.query(
      new QueryStream(sql, params, { batchSize: BATCH_SIZE })
    );

    for await (const row of stream) {
      yield row;
    }
  } finally {
    if (stream && !stream.destroyed) stream.destroy();
    client.release();
  }
}

async function tableExists(name) {
  const result = await pool.query(
    "SELECT to_regclass($1) IS NOT NULL AS exists",
    [`public.${name}`]
  );
  return result.rows[0].exists;
}

async function getColumns(name) {
  const result = await pool.query(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position`,
    [name]
  );
  return result.rows.map(r => r.column_name);
}

function partsDateLabel(value) {
  const parts = localParts(value);
  if (!parts) return "";
  const [year, month, day] = parts.date.split("-");
  return `${day}.${month} ${parts.label}`;
}

function getBucket(row) {
  const state = row.state || {};

  if (row.phase === "live") {
    return {
      bucket: "LIVE",
      sortTime: Number.MAX_SAFE_INTEGER / 2,
      label: "",
      live: true
    };
  }

  const parts = localParts(row.captured_at);
  if (!parts) return null;

  return {
    bucket: `PRE|${parts.timestamp}`,
    sortTime: parts.timestamp,
    label: parts.label,
    live: false,
    date: parts.date
  };
}

async function discoverGroups() {
  console.log("[1/4] Zaman sütunları belirleniyor...");

  const groups = new Map();
  const dateSet = new Set();

  let currentMatchId = null;
  let currentSequences = new Map();
  let scanned = 0;

  const sql = `
    SELECT x.match_id, x.captured_at, x.phase,
           x.match_minute, x.state, x.point_id
    FROM (
      SELECT p.match_id, p.captured_at, 'prematch'::text AS phase,
             NULL::integer AS match_minute,
             jsonb_build_object('odds', p.odds) AS state,
             p.id AS point_id
      FROM prematch_odds p

      UNION ALL

      SELECT p.match_id, p.captured_at, p.phase,
             p.match_minute, p.state, p.id AS point_id
      FROM match_archive_points p
      WHERE p.phase = 'live'
    ) x
    ORDER BY x.match_id, x.captured_at, x.point_id
  `;

  for await (const row of streamRows(sql)) {
    const id = String(row.match_id);
    scanned++;

    if (id !== currentMatchId) {
      currentMatchId = id;
      currentSequences = new Map();
    }

    const info = getBucket(row);
    if (!info) continue;

    if (info.date) dateSet.add(info.date);

    const sequence = (currentSequences.get(info.bucket) || 0) + 1;
    currentSequences.set(info.bucket, sequence);

    const key = info.live ? `LIVE|${sequence}` : info.bucket;

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        bucket: info.bucket,
        sequence,
        sortTime: info.sortTime,
        label: info.live ? `DK${sequence}` : info.label,
        live: info.live,
        date: info.date || null
      });
    }

    if (scanned % 50000 === 0) {
      console.log("[GRUP TARAMA]", scanned);
    }
  }

  currentSequences.clear();

  const ordered = [...groups.values()].sort((a, b) => {
    if (a.live !== b.live) return a.live ? 1 : -1;
    if (a.bucket === b.bucket) return a.sequence - b.sequence;
    if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
    return a.sequence - b.sequence;
  });

  if (dateSet.size > 1) {
    for (const group of ordered) {
      if (!group.live && group.date) {
        const [year, month, day] = group.date.split("-");
        group.label = `${day}.${month} ${group.label}`;
      }
    }
  }

  const totalColumns = 9 + ordered.length * MARKET_HEADERS.length;

  if (totalColumns > MAX_COLS) {
    throw new Error(
      `Excel sütun sınırı aşıldı: ${totalColumns}. Zaman sütunları bölünmeli.`
    );
  }

  console.log("[GRUP TARAMA TAMAMLANDI]", {
    kayit: scanned,
    zamanGrubu: ordered.length,
    sutun: totalColumns
  });

  return ordered;
}
async function exportHorizontal(workbook, counts, orderedGroups) {
  console.log("[2/4] Yatay arşiv yazılıyor...");

  const sheet = workbook.addWorksheet("Yatay Arşiv", {
    views: [{ state: "frozen", xSplit: 9, ySplit: 2 }]
  });

  const firstHeaders = [
    "Maç ID", "Tarih", "Saat", "Lig", "Ev Sahibi", "Deplasman",
    "Canlı Skor", "İY Skor", "MS Skor"
  ];

  const totalColumns = 9 + orderedGroups.length * MARKET_HEADERS.length;
  const groupIndex = new Map(
    orderedGroups.map((g, i) => [g.key, i])
  );

  const header1 = new Array(totalColumns);
  const header2 = new Array(totalColumns);

  firstHeaders.forEach((v, i) => {
    header1[i] = v;
    header2[i] = null;
  });

  orderedGroups.forEach((g, i) => {
    const start = 9 + i * MARKET_HEADERS.length;

    for (let j = 0; j < MARKET_HEADERS.length; j++) {
      header1[start + j] =
        g.label + (!g.live && g.sequence > 1 ? ` #${g.sequence}` : "");
      header2[start + j] = MARKET_HEADERS[j];
    }
  });

  const h1 = sheet.addRow(header1);
  const h2 = sheet.addRow(header2);

  h1.font = { bold: true, size: 10 };
  h2.font = { bold: true };

  for (let i = 0; i < orderedGroups.length; i++) {
    const start = 10 + i * MARKET_HEADERS.length;
    const end = start + MARKET_HEADERS.length - 1;
    sheet.mergeCells(1, start, 1, end);
  }

  h1.commit();
  h2.commit();

  sheet.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: 2, column: totalColumns }
  };

  const sql = `
    SELECT
      m.id AS match_id,
      m.starts_at,
      m.competition,
      m.home,
      m.away,
      m.score AS live_score,
      m.score_ht,
      m.score_ft,
      x.point_id,
      x.captured_at,
      x.phase,
      x.match_minute,
      x.score,
      x.state
    FROM (
      SELECT p.id AS point_id, p.match_id, p.captured_at,
             'prematch'::text AS phase, NULL::integer AS match_minute,
             NULL::text AS score,
             jsonb_build_object('odds', p.odds) AS state
      FROM prematch_odds p

      UNION ALL

      SELECT p.id AS point_id, p.match_id, p.captured_at,
             p.phase, p.match_minute, p.score, p.state
      FROM match_archive_points p
      WHERE p.phase = 'live'
    ) x
    LEFT JOIN matches m ON m.id = x.match_id
    ORDER BY x.match_id, x.captured_at, x.point_id
  `;

  let currentId = null;
  let item = null;
  let sequenceMap = new Map();
  let rowCount = 0;
  let pointCount = 0;

  function writeMatch() {
    if (!item) return;

    const row = new Array(totalColumns);

    row[0] = item.id;
    row[1] = item.validDate;
    row[2] = item.validDate;
    row[3] = item.competition;
    row[4] = item.home;
    row[5] = item.away;
    row[6] = item.liveScore;
    row[7] = item.scoreHt;
    row[8] = item.scoreFt;

    for (const [index, values] of item.points) {
      const offset = 9 + index * MARKET_HEADERS.length;

      for (let j = 0; j < values.length; j++) {
        if (values[j] !== null && values[j] !== undefined && values[j] !== "") {
          row[offset + j] = values[j];
        }
      }
    }

    const excelRow = sheet.addRow(row);
    excelRow.getCell(2).numFmt = "dd.mm.yyyy";
    excelRow.getCell(3).numFmt = "hh:mm";
    excelRow.commit();

    rowCount++;
    item = null;
  }

  for await (const r of streamRows(sql)) {
    const id = String(r.match_id);

    if (id !== currentId) {
      writeMatch();
      currentId = id;
      sequenceMap = new Map();

      const d = r.starts_at ? new Date(r.starts_at) : null;

      item = {
        id,
        validDate: d && Number.isFinite(d.getTime()) ? d : null,
        competition: r.competition ?? null,
        home: r.home ?? null,
        away: r.away ?? null,
        liveScore: r.live_score ?? null,
        scoreHt: r.score_ht ?? null,
        scoreFt: r.score_ft ?? null,
        points: new Map()
      };
    }

    const info = getBucket(r);
    if (!info) continue;

    const sequence = (sequenceMap.get(info.bucket) || 0) + 1;
    sequenceMap.set(info.bucket, sequence);

    const key = info.live ? `LIVE|${sequence}` : info.bucket;
    const index = groupIndex.get(key);

    if (index === undefined) continue;

    item.points.set(index, getPointValues(r));
    pointCount++;
  }

  writeMatch();

  for (let c = 1; c <= 9; c++) {
    sheet.getColumn(c).width =
      [13, 13, 11, 20, 22, 22, 13, 13, 13][c - 1];
  }

  for (let c = 10; c <= totalColumns; c++) {
    sheet.getColumn(c).width = 13;
  }

  sheet.commit();

  counts.horizontal_archive = rowCount;
  counts.horizontal_points = pointCount;
  counts.horizontal_time_columns = orderedGroups.length;
  counts.horizontal_market_cells =
    orderedGroups.length * MARKET_HEADERS.length;
  counts.horizontal_odds_columns = orderedGroups.length * 10;
  counts.horizontal_stats_columns = orderedGroups.length * 14;

  console.log("[YATAY ARŞİV]", {
    mac: rowCount,
    nokta: pointCount,
    zamanGrubu: orderedGroups.length
  });
}

async function exportDetailTable(workbook, name, counts) {
  if (!(await tableExists(name))) {
    counts[name] = "Tablo bulunamadı";
    return;
  }

  const columns = await getColumns(name);

  if (!columns.length) {
    counts[name] = 0;
    return;
  }

  const sheet = workbook.addWorksheet(sheetName(name), {
    views: [{ state: "frozen", ySplit: 1 }]
  });
  const header = sheet.addRow(columns);
  header.font = { bold: true };
  header.commit();



  const sql = `SELECT * FROM public."${name}" ORDER BY 1`;
  let count = 0;

  for await (const record of streamRows(sql)) {
    const row = sheet.addRow(
      columns.map(c => excelValue(record[c]))
    );
    row.commit();
    count++;

    if (count % 50000 === 0) {
      console.log(`[${name}]`, count);
    }

    if (count >= MAX_ROWS - 1) {
      throw new Error(`${name} tablosu Excel satır sınırını aştı.`);
    }
  }

  sheet.commit();
  counts[name] = count;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const file = path.join(
    OUT,
    `CANLIORANARSIVI_STREAM_${new Date().toISOString().replace(/[:.]/g, "-")}.xlsx`
  );

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: file,
    useStyles: true,
    useSharedStrings: false
  });

  workbook.creator = "CANLIORANARŞİVİ";
  workbook.created = new Date();

  const counts = {};

  try {
    const groups = await discoverGroups();

    await exportHorizontal(workbook, counts, groups);

    for (const table of [
      "matches",
      "prematch_odds",
      "odds_snapshots",
      "events",
      "event_versions",
      "match_archive_points",
      "polls"
    ]) {
      console.log("[TABLO]", table);
      await exportDetailTable(workbook, table, counts);
    }

    const summary = workbook.addWorksheet("Özet");

    summary.addRow(["CANLIORANARŞİVİ — XLSX"]).commit();
    summary.addRow(["Oluşturulma", new Date()]).commit();
    summary.addRow([]).commit();

    const header = summary.addRow(["Bölüm", "Kayıt / Bilgi"]);
    header.font = { bold: true };
    header.commit();

    for (const [key, value] of Object.entries(counts)) {
      summary.addRow([key, value]).commit();
    }

    summary.getColumn(1).width = 36;
    summary.getColumn(2).width = 28;
    summary.commit();

    await workbook.commit();

    console.log("\n[XLSX] Oluşturuldu:", file);
    console.log("[XLSX] Kayıtlar:", JSON.stringify(counts, null, 2));
  } catch (error) {
    console.error("[XLSX HATA]", error);
    throw error;
  }
}

main()
  .catch(error => {
    console.error("[EXPORT BAŞARISIZ]", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
