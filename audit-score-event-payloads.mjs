import { pool } from "../src/db/pool.js";

const section = (name, rows) => {
  console.log(`\n========== ${name} ==========`);
  console.log(JSON.stringify(rows, null, 2));
};

try {
  // 1. Legacy scoreHome / scoreAway nesnelerinin gerçek içeriği
  const rawScores = await pool.query(`
    SELECT
      id,
      home,
      away,
      raw->'scoreHome' AS score_home,
      raw->'scoreAway' AS score_away,
      raw->'scoreData' AS score_data
    FROM matches
    WHERE jsonb_typeof(raw->'scoreHome') = 'object'
       OR jsonb_typeof(raw->'scoreAway') = 'object'
    ORDER BY id
    LIMIT 15
  `);

  section("1. RAW SCORE NESNELERİ", rawScores.rows);

  // 2. Skorla ilgili olayların ham payload içerikleri
  const scoreEvents = await pool.query(`
    SELECT
      e.match_id,
      m.home,
      m.away,
      e.event_type,
      e.minute,
      e.period,
      e.provider,
      e.collected_at,
      e.payload
    FROM events e
    LEFT JOIN matches m ON m.id = e.match_id
    WHERE e.event_type IN (
      'goal',
      'periodscore',
      'match_ended',
      'canceled_event',
      'penalty',
      'penalty_missed',
      'penalty_rewarded'
    )
    ORDER BY e.collected_at DESC
    LIMIT 100
  `);

  section("2. SKOR OLAYLARININ HAM PAYLOAD'LARI", scoreEvents.rows);

  // 3. Aynı maçtaki olayların zaman sıralaması
  const selectedMatches = [
    ...new Set(
      scoreEvents.rows
        .filter(x => ["goal", "periodscore", "match_ended", "canceled_event"].includes(x.event_type))
        .map(x => x.match_id)
    )
  ].slice(0, 12);

  if (selectedMatches.length) {
    const timelines = await pool.query(`
      SELECT
        e.match_id,
        m.home,
        m.away,
        e.event_type,
        e.minute,
        e.period,
        e.collected_at,
        e.payload
      FROM events e
      LEFT JOIN matches m ON m.id = e.match_id
      WHERE e.match_id = ANY($1::text[])
        AND e.event_type IN (
          'goal',
          'periodscore',
          'match_ended',
          'canceled_event',
          'penalty',
          'penalty_missed',
          'penalty_rewarded'
        )
      ORDER BY e.match_id, e.collected_at
    `, [selectedMatches]);

    section("3. MAÇ BAZLI SKOR OLAY ZAMAN ÇİZELGESİ", timelines.rows);
  }

  console.log("\nDENETİM TAMAMLANDI: Hiçbir kayıt değiştirilmedi.");
} catch (error) {
  console.error("DENETİM HATASI:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
