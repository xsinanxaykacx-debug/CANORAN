import "dotenv/config";
import { pool } from "../src/db/pool.js";

async function main() {
  const queries = [
    ["MAÇ TARİHİ VE TEMEL ALANLAR", `
      SELECT
        COUNT(*) AS toplam_mac,
        COUNT(*) FILTER (WHERE starts_at IS NULL) AS tarihsiz,
        COUNT(*) FILTER (WHERE home IS NULL OR home = '') AS ev_sahibi_eksik,
        COUNT(*) FILTER (WHERE away IS NULL OR away = '') AS deplasman_eksik,
        COUNT(*) FILTER (WHERE score_ht IS NOT NULL) AS iy_skor_var,
        COUNT(*) FILTER (WHERE score_ft IS NOT NULL) AS ms_skor_var
      FROM matches
    `],
    ["ARŞİV NOKTALARI", `
      SELECT COUNT(*) AS toplam,
             COUNT(DISTINCT match_id) AS mac_sayisi,
             COUNT(*) FILTER (WHERE state IS NULL) AS state_eksik
      FROM match_archive_points
    `]
  ];

  for (const [label, sql] of queries) {
    console.log("\n========== " + label + " ==========");
    const result = await pool.query(sql);
    console.table(result.rows);
  }

  console.log("\n========== DETAY TABLOLARI ==========");

  for (const table of [
    "matches",
    "odds_snapshots",
    "events",
    "event_versions",
    "match_archive_points",
    "polls"
  ]) {
    const exists = await pool.query(
      "SELECT to_regclass($1) IS NOT NULL AS ok",
      [`public.${table}`]
    );

    if (!exists.rows[0].ok) {
      console.log(table, "YOK");
      continue;
    }

    const result = await pool.query(
      `SELECT COUNT(*)::bigint AS adet FROM public."${table}"`
    );

    console.log(table, result.rows[0].adet.toString());
  }
}

main()
  .catch(console.error)
  .finally(() => pool.end());
