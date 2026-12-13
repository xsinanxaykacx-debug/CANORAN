import { pool } from "../src/db/pool.js";

const sections = [
  {
    title: "1. GENEL MAÇ VE SKOR DURUMU",
    sql: `
      SELECT
        COUNT(*) AS total_matches,
        COUNT(*) FILTER (
          WHERE score ~ '^\\d{1,2}-\\d{1,2}$'
        ) AS valid_current_scores,
        COUNT(*) FILTER (
          WHERE score IS NULL OR score = ''
        ) AS empty_current_scores,
        COUNT(*) FILTER (
          WHERE jsonb_typeof(raw->'scoreHome') IS NOT NULL
        ) AS has_raw_score_home,
        COUNT(*) FILTER (
          WHERE jsonb_typeof(raw->'scoreAway') IS NOT NULL
        ) AS has_raw_score_away,
        COUNT(*) FILTER (
          WHERE jsonb_typeof(raw->'scoreData') IS NOT NULL
        ) AS has_raw_score_data
      FROM matches
    `
  },
  {
    title: "2. RAW SKOR ALANLARININ GERÇEK TİPLERİ",
    sql: `
      SELECT
        jsonb_typeof(raw->'scoreHome') AS score_home_type,
        jsonb_typeof(raw->'scoreAway') AS score_away_type,
        jsonb_typeof(raw->'scoreData') AS score_data_type,
        COUNT(*) AS records
      FROM matches
      GROUP BY 1,2,3
      ORDER BY records DESC
    `
  },
  {
    title: "3. EVENT TÜRÜNE GÖRE SKOR KAPSAMI",
    sql: `
      SELECT
        event_type,
        COUNT(*) AS records,
        COUNT(DISTINCT match_id) AS matches,
        COUNT(*) FILTER (
          WHERE jsonb_typeof(payload->'result') = 'object'
        ) AS has_result_object,
        COUNT(*) FILTER (
          WHERE payload->'result'->>'home' ~ '^\\d+$'
            AND payload->'result'->>'away' ~ '^\\d+$'
        ) AS has_numeric_result,
        COUNT(*) FILTER (
          WHERE payload->'periodscore'->>'home' ~ '^\\d+$'
            AND payload->'periodscore'->>'away' ~ '^\\d+$'
        ) AS has_numeric_periodscore
      FROM events
      GROUP BY event_type
      ORDER BY matches DESC, records DESC
    `
  },
  {
    title: "4. MAÇ SONU SKOR KAPSAMI",
    sql: `
      SELECT
        COUNT(DISTINCT match_id) AS matches_with_match_ended,
        COUNT(DISTINCT match_id) FILTER (
          WHERE payload->'result'->>'home' ~ '^\\d+$'
            AND payload->'result'->>'away' ~ '^\\d+$'
        ) AS matches_with_numeric_final_score,
        COUNT(*) FILTER (
          WHERE payload->'result'->>'home' ~ '^\\d+$'
            AND payload->'result'->>'away' ~ '^\\d+$'
        ) AS final_score_event_records
      FROM events
      WHERE event_type = 'match_ended'
    `
  },
  {
    title: "5. İLK DEVRE SKOR KAPSAMI",
    sql: `
      SELECT
        COUNT(DISTINCT match_id) AS matches_with_periodscore,
        COUNT(DISTINCT match_id) FILTER (
          WHERE (
            payload->'result'->>'home' ~ '^\\d+$'
            AND payload->'result'->>'away' ~ '^\\d+$'
          ) OR (
            payload->'periodscore'->>'home' ~ '^\\d+$'
            AND payload->'periodscore'->>'away' ~ '^\\d+$'
          )
        ) AS matches_with_numeric_period_score,
        COUNT(DISTINCT match_id) FILTER (
          WHERE COALESCE(
            payload->>'periodnumber',
            payload->>'period'
          ) = '1'
        ) AS matches_with_first_period_record
      FROM events
      WHERE event_type = 'periodscore'
    `
  },
  {
    title: "6. GOL EVENTLERİNDE SKOR KAPSAMI",
    sql: `
      SELECT
        COUNT(*) AS goal_events,
        COUNT(DISTINCT match_id) AS matches_with_goal_events,
        COUNT(*) FILTER (
          WHERE payload->'result'->>'home' ~ '^\\d+$'
            AND payload->'result'->>'away' ~ '^\\d+$'
        ) AS goals_with_numeric_result,
        COUNT(*) FILTER (
          WHERE COALESCE(payload->>'disabled','0') <> '0'
        ) AS disabled_goal_events,
        COUNT(*) FILTER (
          WHERE payload->>'team' IN ('home','away')
        ) AS goals_with_team
      FROM events
      WHERE event_type = 'goal'
    `
  }
];

async function runSection(section) {
  console.log(`\n========== ${section.title} ==========`);

  const result = await pool.query(section.sql);
  console.table(result.rows);
}

async function main() {
  for (const section of sections) {
    await runSection(section);
  }

  console.log("\n========== 7. MAÇ SONU SKOR ÖRNEKLERİ ==========");

  const finalSamples = await pool.query(`
    SELECT
      e.match_id,
      m.home,
      m.away,
      e.payload->>'name' AS event_name,
      e.payload->'result'->>'home' AS final_home,
      e.payload->'result'->>'away' AS final_away,
      e.payload->'status'->>'name' AS result_status,
      e.payload->>'disabled' AS disabled,
      e.collected_at
    FROM events e
    LEFT JOIN matches m ON m.id = e.match_id
    WHERE e.event_type = 'match_ended'
    ORDER BY e.collected_at DESC
    LIMIT 20
  `);

  console.table(finalSamples.rows);

  console.log("\n========== 8. İLK DEVRE SKOR ÖRNEKLERİ ==========");

  const halfSamples = await pool.query(`
    SELECT
      e.match_id,
      m.home,
      m.away,
      e.payload->>'name' AS event_name,
      e.payload->>'periodnumber' AS period_number,
      e.payload->>'period' AS period,
      e.payload->'result'->>'home' AS result_home,
      e.payload->'result'->>'away' AS result_away,
      e.payload->'periodscore'->>'home' AS period_home,
      e.payload->'periodscore'->>'away' AS period_away,
      e.payload->>'disabled' AS disabled,
      e.collected_at
    FROM events e
    LEFT JOIN matches m ON m.id = e.match_id
    WHERE e.event_type = 'periodscore'
    ORDER BY e.collected_at DESC
    LIMIT 25
  `);

  console.table(halfSamples.rows);

  console.log("\n========== 9. GOL EVENT ÖRNEKLERİ ==========");

  const goalSamples = await pool.query(`
    SELECT
      e.match_id,
      m.home,
      m.away,
      e.payload->>'team' AS scoring_team,
      e.payload->>'time' AS event_minute,
      e.payload->'result'->>'home' AS result_home,
      e.payload->'result'->>'away' AS result_away,
      e.payload->>'owngoal' AS own_goal,
      e.payload->>'penalty' AS penalty,
      e.payload->>'disabled' AS disabled,
      e.payload->'scorer'->>'name' AS scorer,
      e.collected_at
    FROM events e
    LEFT JOIN matches m ON m.id = e.match_id
    WHERE e.event_type = 'goal'
    ORDER BY e.collected_at DESC
    LIMIT 30
  `);

  console.table(goalSamples.rows);

  console.log("\n========== 10. SCORE HOME / AWAY ÖRNEKLERİ ==========");

  const rawSamples = await pool.query(`
    SELECT
      id,
      home,
      away,
      score,
      jsonb_typeof(raw->'scoreHome') AS home_type,
      raw->'scoreHome' AS raw_score_home,
      jsonb_typeof(raw->'scoreAway') AS away_type,
      raw->'scoreAway' AS raw_score_away
    FROM matches
    WHERE raw ? 'scoreHome' OR raw ? 'scoreAway'
    LIMIT 12
  `);

  console.table(rawSamples.rows);

  console.log("\nDENETİM TAMAMLANDI: Hiçbir kayıt değiştirilmedi.");
}

main()
  .catch(error => {
    console.error("\nDENETİM HATASI:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
