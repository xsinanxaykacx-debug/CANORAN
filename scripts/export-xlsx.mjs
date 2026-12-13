import "dotenv/config";
import ExcelJS from "exceljs";
import { pool } from "../src/db/pool.js";
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("exports");
const MAX_ROWS = 1048576;
const MAX_COLS = 16384;
const TZ = "Europe/Istanbul";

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
  hourCycle: "h23"
});

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

function sheetName(value) {
  return String(value).replace(/[\\/*?:[\]]/g, "_").slice(0, 31);
}

function excelValue(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value;
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "bigint") return value.toString();
  return value;
}

function localParts(value) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;

  const parts = Object.fromEntries(
    dateTimeFormatter.formatToParts(d).map(x => [x.type, x.value])
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`,
    label: `${parts.hour}:${parts.minute}`,
    timestamp: d.getTime()
  };
}

function parseMinute(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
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
  ].map(v => v ?? "");
}

function getStats(state) {
  const stats = state?.stats || {};
  const home = stats.home || {};
  const away = stats.away || {};

  return [
    home.corners ?? "",
    away.corners ?? "",
    home.yellowCards ?? "",
    away.yellowCards ?? "",
    home.redCards ?? "",
    away.redCards ?? "",
    home.saves ?? "",
    away.saves ?? "",
    home.shotsOnTarget ?? "",
    away.shotsOnTarget ?? "",
    home.assists ?? "",
    away.assists ?? "",
    home.fouls ?? "",
    away.fouls ?? ""
  ];
}

function getPointValues(row) {
  const state = row.state || {};

  return [
    ...getOdds(state),
    row.phase === "live"
      ? row.match_minute ?? state.minute ?? ""
      : "",
    row.score ?? state.score ?? "",
    ...getStats(state)
  ];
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

function addDetailRows(workbook, name, rows, columns, counts) {
  let sheetNo = 1;
  let sheet = workbook.addWorksheet(sheetName(name));

  sheet.addRow(columns);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  let count = 0;

  for (const record of rows) {
    if (sheet.rowCount >= MAX_ROWS) {
      sheetNo++;
      sheet = workbook.addWorksheet(sheetName(`${name}_${sheetNo}`));
      sheet.addRow(columns);
      sheet.getRow(1).font = { bold: true };
      sheet.views = [{ state: "frozen", ySplit: 1 }];
    }

    sheet.addRow(columns.map(c => excelValue(record[c])));
    count++;
  }

  counts[name] = count;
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

  const result = await pool.query(
    `SELECT * FROM public."${name}" ORDER BY 1`
  );

  addDetailRows(workbook, name, result.rows, columns, counts);
}

async function exportHorizontal(workbook, counts) {
  if (!(await tableExists("match_archive_points"))) {
    throw new Error("match_archive_points tablosu bulunamadı.");
  }

  const result = await pool.query(`
    SELECT
      m.id AS match_id,
      m.starts_at,
      m.competition,
      m.home,
      m.away,
      m.score AS live_score,
      m.score_ht,
      m.score_ft,
      p.id AS point_id,
      p.captured_at,
      p.phase,
      p.match_minute,
      p.score,
      p.state
    FROM match_archive_points p
    LEFT JOIN matches m ON m.id = p.match_id
    ORDER BY p.match_id, p.captured_at, p.id
  `);

  const matches = new Map();
  const groups = new Map();
  const dateSet = new Set();

  // Her maçın kendi zaman çizelgesinde aynı dakika içindeki
  // kayıtları #1, #2, #3 şeklinde sıralar.
  for (const r of result.rows) {
    const id = String(r.match_id);
    const state = r.state || {};
    const live = r.phase === "live";

    if (!matches.has(id)) {
      matches.set(id, {
        id,
        date: r.starts_at ?? null,
        competition: r.competition ?? "",
        home: r.home ?? "",
        away: r.away ?? "",
        liveScore: r.live_score ?? "",
        scoreHt: r.score_ht ?? "",
        scoreFt: r.score_ft ?? "",
        points: new Map()
      });
    }

    const item = matches.get(id);
    let bucket;
    let sortTime;
    let label;

    if (live) {
      const minute = parseMinute(r.match_minute ?? state.minute);
      if (minute === null) continue;

      bucket = `LIVE|${minute}`;
      sortTime = Number.MAX_SAFE_INTEGER / 2 + minute;
      label = `DK${minute}`;
    } else {
      const parts = localParts(r.captured_at);
      if (!parts) continue;

      bucket = `PRE|${parts.minute}`;
      sortTime = parts.timestamp;
      label = parts.label;
      dateSet.add(parts.date);
    }

    if (!item._sequence) item._sequence = new Map();

    const sequence = (item._sequence.get(bucket) || 0) + 1;
    item._sequence.set(bucket, sequence);

    const groupKey = `${bucket}|${sequence}`;

    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        key: groupKey,
        bucket,
        sequence,
        sortTime,
        label,
        live
      });
    }

    const group = groups.get(groupKey);

    if (!live && dateSet.size > 1) {
      group.label = `${partsDateLabel(r.captured_at)} ${label}`;
    }

    item.points.set(groupKey, getPointValues(r));
  }

  function partsDateLabel(value) {
    const parts = localParts(value);
    if (!parts) return "";
    const [year, month, day] = parts.date.split("-");
    return `${day}.${month} ${parts.label}`;
  }

  const orderedGroups = [...groups.values()].sort((a, b) => {
    if (a.live !== b.live) return a.live ? 1 : -1;
    if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
    return a.sequence - b.sequence;
  });

  const totalColumns = 9 + orderedGroups.length * MARKET_HEADERS.length;

  if (totalColumns > MAX_COLS) {
    throw new Error(
      `Excel sütun sınırı aşıldı: ${totalColumns}. Arşivi dönemlere bölmek gerekiyor.`
    );
  }

  const sheet = workbook.addWorksheet("Yatay Arşiv");

  const firstHeaders = [
    "Maç ID", "Tarih", "Saat", "Lig", "Ev Sahibi", "Deplasman", "Canlı Skor", "İY Skor", "MS Skor"
  ];

  sheet.addRow([
    ...firstHeaders,
    ...orderedGroups.flatMap(g =>
      Array(MARKET_HEADERS.length).fill(g.label + (
        g.sequence > 1 ? ` #${g.sequence}` : ""
      ))
    )
  ]);

  sheet.addRow([
    ...Array(firstHeaders.length).fill(""),
    ...orderedGroups.flatMap(() => MARKET_HEADERS)
  ]);

  for (let i = 0; i < orderedGroups.length; i++) {
    const start = firstHeaders.length + 1 + i * MARKET_HEADERS.length;
    const end = start + MARKET_HEADERS.length - 1;
    sheet.mergeCells(1, start, 1, end);
  }

  sheet.getRow(1).font = { bold: true, size: 10 };
  sheet.getRow(2).font = { bold: true };
  sheet.views = [{ state: "frozen", xSplit: 9, ySplit: 2 }];

  sheet.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: 2, column: totalColumns }
  };

  let rowCount = 0;

  for (const item of matches.values()) {
    if (sheet.rowCount >= MAX_ROWS) {
      throw new Error("Yatay arşiv Excel satır sınırını aştı.");
    }

    const d = item.date ? new Date(item.date) : null;
    const validDate = d && Number.isFinite(d.getTime()) ? d : null;

    const row = [
      item.id,
      validDate,
      validDate,
      item.competition,
      item.home,
      item.away,
      item.liveScore,
      item.scoreHt,
      item.scoreFt
    ];

    for (const group of orderedGroups) {
      const values = item.points.get(group.key);

      if (values) {
        row.push(...values);
      } else {
        row.push(...Array(MARKET_HEADERS.length).fill(""));
      }
    }

    sheet.addRow(row);
    rowCount++;
  }

  sheet.getColumn(1).width = 13;
  sheet.getColumn(2).width = 13;
  sheet.getColumn(3).width = 11;
  sheet.getColumn(4).width = 20;
  sheet.getColumn(5).width = 22;
  sheet.getColumn(6).width = 22;
  sheet.getColumn(7).width = 13;
  sheet.getColumn(8).width = 13;
  sheet.getColumn(9).width = 13;

  for (let c = 10; c <= totalColumns; c++) {
    sheet.getColumn(c).width = 13;
  }

  for (let r = 3; r <= sheet.rowCount; r++) {
    sheet.getCell(r, 2).numFmt = "dd.mm.yyyy";
    sheet.getCell(r, 3).numFmt = "hh:mm";
  }

  counts.horizontal_archive = rowCount;
  counts.horizontal_time_columns = orderedGroups.length;
  counts.horizontal_market_cells =
    orderedGroups.length * MARKET_HEADERS.length;
  counts.horizontal_odds_columns = orderedGroups.length * 10;
  counts.horizontal_stats_columns = orderedGroups.length * 14;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CANLIORANARŞİVİ";
  workbook.created = new Date();

  const counts = {};

  await exportHorizontal(workbook, counts);

  for (const table of [
    "matches",
    "odds_snapshots",
    "events",
    "event_versions",
    "match_archive_points",
    "polls"
  ]) {
    await exportDetailTable(workbook, table, counts);
  }

  const summary = workbook.addWorksheet("Özet");

  summary.addRow(["CANLIORANARŞİVİ — XLSX"]);
  summary.addRow(["Oluşturulma", new Date()]);
  summary.addRow([]);
  summary.addRow(["Bölüm", "Kayıt / Bilgi"]);

  for (const [key, value] of Object.entries(counts)) {
    summary.addRow([key, value]);
  }

  summary.getRow(1).font = { bold: true, size: 14 };
  summary.getRow(4).font = { bold: true };
  summary.columns = [{ width: 36 }, { width: 28 }];

  const file = path.join(
    OUT,
    `CANLIORANARSIVI_${new Date().toISOString().replace(/[:.]/g, "-")}.xlsx`
  );

  await workbook.xlsx.writeFile(file);

  console.log("\n[XLSX] Oluşturuldu:", file);
  console.log("[XLSX] Kayıtlar:", JSON.stringify(counts, null, 2));
}

main()
  .catch(error => {
    console.error("[XLSX HATA]", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });


