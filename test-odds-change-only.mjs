import { pool } from "../src/db/pool.js";
import { saveHorizontalArchivePoints } from "../src/collector/horizontalArchive.js";
const id = "__odds_change_only_test__";
const markets = [
  { i: "m1", st: 1, n: "Maç Sonucu", o: [{ i: "1", n: "1", odd: 1.8 }, { i: "x", n: "0", odd: 3.2 }, { i: "2", n: "2", odd: 4.1 }] },
  { i: "m2", st: 88, n: "İlk Yarı", o: [{ i: "a", n: "1", odd: 2.1 }, { i: "b", n: "0", odd: 3.0 }] }
];
try {
  await pool.query("DELETE FROM match_archive_points WHERE match_id=$1", [id]);
  await pool.query("DELETE FROM odds_snapshots WHERE match_id=$1", [id]);
  await pool.query("DELETE FROM matches WHERE id=$1", [id]);
  await pool.query("INSERT INTO matches (id,status,odds,raw) VALUES ($1,'0','[]'::jsonb,'{}'::jsonb)", [id]);
  const first = await saveHorizontalArchivePoints([{ id, markets }], "2026-12-13T08:00:00.000Z");
  const same = await saveHorizontalArchivePoints([{ id, markets: structuredClone(markets) }], "2026-12-13T08:00:15.000Z");
  const changedMarkets = structuredClone(markets);
  changedMarkets[0].o[0].odd = 1.75;
  const changed = await saveHorizontalArchivePoints([{ id, markets: changedMarkets }], "2026-12-13T08:00:30.000Z");
  const check = await pool.query("SELECT COUNT(*)::int AS count, jsonb_array_length((array_agg(odds ORDER BY captured_at DESC))[1])::int AS market_count FROM odds_snapshots WHERE match_id=$1", [id]);
  console.log(JSON.stringify({ first:first.oddsSnapshots, unchanged:same.oddsSnapshots, changed:changed.oddsSnapshots, storedSnapshots:check.rows[0].count, fullMarketsStored:check.rows[0].market_count }));
  if (first.oddsSnapshots !== 1 || same.oddsSnapshots !== 0 || changed.oddsSnapshots !== 1 || check.rows[0].count !== 2 || check.rows[0].market_count !== 2) process.exitCode = 1;
} finally {
  await pool.query("DELETE FROM match_archive_points WHERE match_id=$1", [id]);
  await pool.query("DELETE FROM odds_snapshots WHERE match_id=$1", [id]);
  await pool.query("DELETE FROM matches WHERE id=$1", [id]);
  await pool.end();
}