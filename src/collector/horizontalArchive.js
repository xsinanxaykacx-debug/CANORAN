import { pool } from "../db/pool.js";

const MARKET_GROUPS = {
  ms: new Set([1, 4]),
  iy: new Set([88, 47]),
  au25: new Set([101, 14]),
  kg: new Set([89, 131])
};

function numberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeLabel(value) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function outcomeMap(market) {
  const map = new Map();

  for (const outcome of Array.isArray(market?.o) ? market.o : []) {
    map.set(normalizeLabel(outcome?.n), numberOrNull(outcome?.odd));
  }

  return map;
}

function selectMarket(markets, group, lineCheck = null) {
  const allowed = MARKET_GROUPS[group];

  const candidates = (Array.isArray(markets) ? markets : []).filter(m => {
    if (!allowed.has(Number(m?.st))) return false;

    if (lineCheck !== null && Number(m?.sov) !== lineCheck) return false;
    if (lineCheck === null && m?.sov != null) return false;

    const labels = new Set(
      (Array.isArray(m?.o) ? m.o : []).map(o => normalizeLabel(o?.n))
    );

    if ((group === "ms" || group === "iy") &&
        !["1", "0", "2"].every(x => labels.has(x))) return false;

    if (group === "kg" &&
        !(labels.has("var") && labels.has("yok"))) return false;

    if (group === "au25" &&
        !(labels.has("alt") && labels.has("ust"))) return false;

    return true;
  });

  return candidates[0] || null;
}

function pickValues(market, group) {
  if (!market) {
    return group === "ms" || group === "iy"
      ? [null, null, null]
      : [null, null];
  }

  const values = outcomeMap(market);

  if (group === "ms" || group === "iy") {
    return [
      values.get("1") ?? null,
      values.get("0") ?? values.get("x") ?? null,
      values.get("2") ?? null
    ];
  }

  if (group === "au25") {
    return [values.get("alt") ?? null, values.get("ust") ?? null];
  }

  if (group === "kg") {
    return [values.get("var") ?? null, values.get("yok") ?? null];
  }

  return [];
}

function normalizeSelectedOdds(markets) {
  return {
    ms: pickValues(selectMarket(markets, "ms"), "ms"),
    iy: pickValues(selectMarket(markets, "iy"), "iy"),
    au25: pickValues(selectMarket(markets, "au25", 2.5), "au25"),
    kg: pickValues(selectMarket(markets, "kg"), "kg")
  };
}

function hasTrackedOdds(odds) {
  return Object.values(odds).some(values =>
    values.some(value => value !== null)
  );
}

function fullOddsSignature(markets) {
  const normalized = (Array.isArray(markets) ? markets : []).map(m => ({
    marketId: m?.i == null ? null : String(m.i),
    type: m?.st == null ? null : String(m.st),
    line: m?.sov == null ? null : String(m.sov),
    name: m?.n == null ? null : String(m.n),
    status: m?.s == null ? null : String(m.s),
    outcomes: (Array.isArray(m?.o) ? m.o : []).map(o => ({
      id: o?.i == null ? null : String(o.i),
      name: String(o?.n ?? ""),
      odd: numberOrNull(o?.odd)
    })).sort((a, b) =>
      (String(a.id ?? "") + "|" + a.name)
        .localeCompare(String(b.id ?? "") + "|" + b.name)
    )
  })).sort((a, b) =>
    (String(a.type ?? "") + "|" + String(a.line ?? "") + "|" +
     String(a.marketId ?? "") + "|" + String(a.name ?? ""))
      .localeCompare(
        String(b.type ?? "") + "|" + String(b.line ?? "") + "|" +
        String(b.marketId ?? "") + "|" + String(b.name ?? "")
      )
  );

  return JSON.stringify(normalized);
}

function hasUsableOdds(markets) {
  return (Array.isArray(markets) ? markets : []).some(m =>
    (Array.isArray(m?.o) ? m.o : [])
      .some(o => numberOrNull(o?.odd) !== null)
  );
}

function teamStats(rows) {
  const stats = {
    home: {
      corners: 0, yellowCards: 0, redCards: 0,
      saves: 0, shotsOnTarget: 0, assists: 0, fouls: 0
    },
    away: {
      corners: 0, yellowCards: 0, redCards: 0,
      saves: 0, shotsOnTarget: 0, assists: 0, fouls: 0
    },
    available: {
      corners: false, cards: false, saves: false,
      shotsOnTarget: false, assists: false, fouls: false
    }
  };

  for (const row of rows) {
    const side = row.team === "home"
      ? "home"
      : row.team === "away" ? "away" : null;

    if (!side) continue;

    const type = String(row.event_type || "");

    if (type === "corner") {
      stats[side].corners++;
      stats.available.corners = true;
    }

    if (type === "card") {
      const card = normalizeLabel(
        row.payload?.card || row.payload?.cardtype || row.payload?.name
      );

      if (card.includes("red") || card.includes("kirmizi")) {
        stats[side].redCards++;
      } else {
        stats[side].yellowCards++;
      }

      stats.available.cards = true;
    }

    if (type === "foul") {
      stats[side].fouls++;
      stats.available.fouls = true;
    }

    if (type === "goalkeeper_saved") {
      stats[side].saves++;
      stats.available.saves = true;
    }

    if (type === "shotontarget") {
      stats[side].shotsOnTarget++;
      stats.available.shotsOnTarget = true;
    }

    if (type === "goal") {
      const assists = Array.isArray(row.payload?.assists)
        ? row.payload.assists.length
        : 0;

      stats[side].assists += assists;
      if (assists) stats.available.assists = true;
    }
  }

  return stats;
}

function parseMinute(value) {
  if (value == null || value === "") return null;

  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function saveHorizontalArchivePoints(entries, capturedAt) {
  if (!entries?.length) {
    return {
      inserted: 0,
      changed: 0,
      prematchInserted: 0,
      liveInserted: 0,
      oddsSnapshots: 0,
      oddsChangedMatches: 0
    };
  }

  const ids = [...new Set(entries.map(x => String(x.id)))];

  const [matchesResult, eventsResult, finishedResult] = await Promise.all([
    pool.query(
      `SELECT id, status, minute, score, starts_at, live_started_at
         FROM matches
        WHERE id = ANY($1::text[])`,
      [ids]
    ),

    pool.query(
      `SELECT match_id, event_type,
              payload->>'team' AS team, payload
         FROM events
        WHERE match_id = ANY($1::text[])
          AND (payload->>'_doc' IS NULL OR payload->>'_doc' = 'event')
          AND event_type IN (
            'corner','card','foul','goalkeeper_saved','shotontarget','goal'
          )`,
      [ids]
    ),

    pool.query(
      `SELECT DISTINCT match_id
         FROM events
        WHERE match_id = ANY($1::text[])
          AND event_type = 'match_ended'`,
      [ids]
    )
  ]);

  const matchById = new Map(
    matchesResult.rows.map(x => [String(x.id), x])
  );

  const finishedMatchIds = new Set(
    finishedResult.rows.map(x => String(x.match_id))
  );

  const eventsById = new Map();

  for (const event of eventsResult.rows) {
    const id = String(event.match_id);
    if (!eventsById.has(id)) eventsById.set(id, []);
    eventsById.get(id).push(event);
  }

  let prematchInserted = 0;
  let liveInserted = 0;
  let oddsSnapshots = 0;
  let oddsChangedMatches = 0;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    for (const entry of entries) {
      const id = String(entry.id);
      const match = matchById.get(id);

      if (!match) continue;

      const statusIsLive = String(match.status) === "1";
      const startsAtMs = match.starts_at ? new Date(match.starts_at).getTime() : NaN;
      const capturedAtMs = new Date(capturedAt).getTime();
      const scheduledTimeReached = Number.isFinite(startsAtMs) && startsAtMs <= capturedAtMs;
      const wasLive = Boolean(match.live_started_at);

      if (finishedMatchIds.has(id)) continue;
      if (wasLive && !statusIsLive) continue;

      const odds = normalizeSelectedOdds(entry.markets);
      const tracked = hasTrackedOdds(odds);
      const oddsSignature = JSON.stringify(odds);
      const fullSignature = fullOddsSignature(entry.markets);

      const live = entry.live === true && statusIsLive && scheduledTimeReached;
      const stats = teamStats(eventsById.get(id) || []);

      // Ham piyasa geÃƒÆ’Ã‚Â§miÃƒâ€¦Ã…Â¸i korunur: yalnÃƒâ€Ã‚Â±zca tam piyasa deÃƒâ€Ã…Â¸iÃƒâ€¦Ã…Â¸tiÃƒâ€Ã…Â¸inde yazÃƒâ€Ã‚Â±lÃƒâ€Ã‚Â±r.
      if (hasUsableOdds(entry.markets)) {
      const previousFull = await client.query(
        `SELECT raw->>'signature' AS signature
           FROM odds_snapshots
          WHERE match_id = $1
          ORDER BY captured_at DESC, key DESC
          LIMIT 1`,
        [id]
      );

      if (previousFull.rows[0]?.signature !== fullSignature) {
        const result = await client.query(
          `INSERT INTO odds_snapshots
             (key, match_id, captured_at, odds, raw)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
           ON CONFLICT (key) DO NOTHING`,
          [
            id + "|" + new Date(capturedAt).toISOString(),
            id,
            capturedAt,
            JSON.stringify(entry.markets),
            JSON.stringify({
              source: "full-market-change",
              marketCount: entry.markets.length,
              signature: fullSignature
            })
          ]
        );

        oddsSnapshots += result.rowCount;
        if (result.rowCount) oddsChangedMatches++;
      }
      }

      // Sağlayıcı status=2 maçları tamamlanmış kabul edilir; prematch'e geri yazılmaz.
      if (String(match.status) === "2") continue;

      if (!live) {
        if (!tracked) continue;
        // MAÃƒÆ’Ã¢â‚¬Â¡ ÃƒÆ’Ã¢â‚¬â€œNÃƒÆ’Ã…â€œ: yalnÃƒâ€Ã‚Â±zca seÃƒÆ’Ã‚Â§ilmiÃƒâ€¦Ã…Â¸ oranlarda gerÃƒÆ’Ã‚Â§ek deÃƒâ€Ã…Â¸iÃƒâ€¦Ã…Â¸iklik.
        const previous = await client.query(
          `SELECT odds, signature
             FROM prematch_odds
            WHERE match_id = $1
            ORDER BY captured_at DESC, id DESC
            LIMIT 1`,
          [id]
        );

        if (previous.rows[0]?.signature === oddsSignature) continue;

        const inserted = await client.query(
          `INSERT INTO prematch_odds
             (match_id, captured_at, odds, signature)
           VALUES ($1, $2, $3::jsonb, $4)
           RETURNING id`,
          [id, capturedAt, JSON.stringify(odds), oddsSignature]
        );

        if (!inserted.rowCount) continue;
        prematchInserted++;

        // Ãƒâ€Ã‚Â°lk gÃƒÆ’Ã‚Â¶zlem aÃƒÆ’Ã‚Â§Ãƒâ€Ã‚Â±lÃƒâ€Ã‚Â±Ãƒâ€¦Ã…Â¸, her yeni maÃƒÆ’Ã‚Â§ ÃƒÆ’Ã‚Â¶nÃƒÆ’Ã‚Â¼ gÃƒÆ’Ã‚Â¶zlemi kapanÃƒâ€Ã‚Â±Ãƒâ€¦Ã…Â¸ adayÃƒâ€Ã‚Â±dÃƒâ€Ã‚Â±r.
        await client.query(
          `UPDATE matches
              SET opening_odds = COALESCE(opening_odds, $2::jsonb),
                  prematch_opened_at = COALESCE(prematch_opened_at, $3),
                  closing_odds = $2::jsonb,
                  prematch_closed_at = $3,
                  updated_at = NOW()
            WHERE id = $1
              AND live_started_at IS NULL`,
          [id, JSON.stringify(odds), capturedAt]
        );

        continue;
      }

      // CANLI GEÃƒÆ’Ã¢â‚¬Â¡Ãƒâ€Ã‚Â°Ãƒâ€¦Ã‚Â: kapanÃƒâ€Ã‚Â±Ãƒâ€¦Ã…Â¸ oranÃƒâ€Ã‚Â±nÃƒâ€Ã‚Â± yalnÃƒâ€Ã‚Â±zca ilk canlÃƒâ€Ã‚Â± turda sabitle.
      await client.query(
        `UPDATE matches m
            SET closing_odds = COALESCE(
                  (SELECT p.odds
                     FROM prematch_odds p
                    WHERE p.match_id = m.id
                    ORDER BY p.captured_at DESC, p.id DESC
                    LIMIT 1),
                  m.closing_odds
                ),
                prematch_closed_at = COALESCE(
                  (SELECT p.captured_at
                     FROM prematch_odds p
                    WHERE p.match_id = m.id
                    ORDER BY p.captured_at DESC, p.id DESC
                    LIMIT 1),
                  m.prematch_closed_at
                ),
                live_started_at = $2,
                updated_at = NOW()
          WHERE m.id = $1
            AND m.live_started_at IS NULL`,
        [id, capturedAt]
      );

      // ÃƒÆ’Ã¢â‚¬â€œnceki canlÃƒâ€Ã‚Â± nokta yoksa son maÃƒÆ’Ã‚Â§ ÃƒÆ’Ã‚Â¶nÃƒÆ’Ã‚Â¼ oranÃƒâ€Ã‚Â± karÃƒâ€¦Ã…Â¸Ãƒâ€Ã‚Â±laÃƒâ€¦Ã…Â¸tÃƒâ€Ã‚Â±rma tabanÃƒâ€Ã‚Â±dÃƒâ€Ã‚Â±r.
      if (!tracked) continue;

      const previousLive = await client.query(
        `SELECT signature
           FROM match_archive_points
          WHERE match_id = $1
            AND phase = 'live'
            AND state->>'confirmedLive' = 'true'
          ORDER BY captured_at DESC, id DESC
          LIMIT 1`,
        [id]
      );

      const previousSignature = previousLive.rows[0]?.signature ?? null;

      // İlk doğrulanmış canlı kaydı, maç önü oranları aynı olsa bile sakla.
      if (previousSignature === oddsSignature) {
        continue;
      }

      const minute = parseMinute(match.minute);

      const state = {
        confirmedLive: true,
        odds,
        score: match.score ?? null,
        minute,
        stats
      };

      const point = await client.query(
        `INSERT INTO match_archive_points
           (match_id, captured_at, phase, match_minute,
            score, signature, state)
         VALUES ($1, $2, 'live', $3, $4, $5, $6::jsonb)`,
        [
          id,
          capturedAt,
          minute,
          match.score ?? null,
          oddsSignature,
          JSON.stringify(state)
        ]
      );

      liveInserted += point.rowCount;
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  return {
    inserted: liveInserted,
    changed: prematchInserted + liveInserted,
    prematchInserted,
    liveInserted,
    oddsSnapshots,
    oddsChangedMatches
  };
}