import { Router } from "express";
import { pool } from "../db/pool.js";
import { getCompetitionMap } from "../providers/iddaaCompetitions.js";

const router = Router();

function normalizeMatchScore(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{1,2})\s*[-–:]\s*(\d{1,2})$/);
  return match ? `${match[1]}-${match[2]}` : null;
}

async function addCompetitionNames(matches) {
  const map = await getCompetitionMap();
  return matches.map(match => ({
    ...match,
    score: normalizeMatchScore(match.score),
    competitionName: map.get(Number(match.competition)) || null
  }));
}

function boundedInt(value, fallback, min, max) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return null;
  return Math.min(Math.max(parsed, min), max);
}

function badQuery(res, field) {
  return res.status(400).json({
    ok: false,
    error: "invalid_query",
    message: field + " parametresi geÃ§ersiz."
  });
}

function readEventPayload(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeTimelineEvent(row) {
  const source = readEventPayload(row.payload);
  const type = source.type || row.event_type || null;
  const rawMinute = source.time ?? source.minute ?? row.minute ?? null;
  const numericMinute = rawMinute === null || rawMinute === "" ? null : Number(rawMinute);
  const minute = Number.isFinite(numericMinute)
    ? (numericMinute < 0 ? null : numericMinute)
    : rawMinute;
  const rawPlayer = source.player ?? source.scorer ?? null;
  const player = rawPlayer && typeof rawPlayer === "object"
    ? (rawPlayer.name || null)
    : rawPlayer;

  return {
    id: row.id,
    matchId: row.match_id,
    bri: row.bri,
    type,
    name: source.name || type,
    minute,
    period: source.period ?? row.period ?? null,
    team: source.team ?? null,
    player,
    collectedAt: row.collected_at,
    firstCollectedAt: row.first_collected_at,
    lastCollectedAt: row.last_collected_at,
    payload: row.payload
  };
}

// GET /api/matches?live=1&q=...&limit=50&offset=0
router.get("/", async (req, res, next) => {
  try {
    const limit = boundedInt(req.query.limit, 500, 1, 500);
    const offset = boundedInt(req.query.offset, 0, 0, 10000000);
    if (limit == null) return badQuery(res, "limit");
    if (offset == null) return badQuery(res, "offset");

    const where = [];
    const values = [];
    const requestedFilter = String(req.query.filter ?? "").toLowerCase();
    const legacyLive = String(req.query.live ?? "") === "1" ||
      String(req.query.live ?? "").toLowerCase() === "true";
    const filter = ["all", "live", "prematch"].includes(requestedFilter)
      ? requestedFilter
      : (legacyLive ? "live" : "all");
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";

    if (filter === "live") {
      where.push("status = '1' AND starts_at IS NOT NULL AND starts_at <= NOW() AND live_started_at IS NOT NULL");
    } else if (filter === "prematch") {
      // Başlamamış maç: sağlayıcı status=0 olmalı, başlama zamanı henüz gelmemiş
      // ve maç için canlı başlangıç kaydı bulunmamalı.
      where.push("status = '0' AND starts_at IS NOT NULL AND starts_at > NOW() AND live_started_at IS NULL");
    } else {
      where.push("status IN ('0', '1', '2')");
    }
    if (q) {
      values.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%");
      const p = "$" + values.length;
      where.push("(home ILIKE " + p + " ESCAPE E'\\\\' OR away ILIKE " + p +
        " ESCAPE E'\\\\' OR competition ILIKE " + p + " ESCAPE E'\\\\')");
    }

    const clause = where.length ? "WHERE " + where.join(" AND ") : "";
    const countResult = await pool.query(
      "SELECT COUNT(*)::bigint AS total FROM matches " + clause,
      values
    );
    const pageValues = [...values, limit, offset];
    const result = await pool.query(
      `SELECT id,bri,home,away,competition,status,minute,score,starts_at,odds,updated_at
       FROM matches ${clause}
       ORDER BY updated_at DESC, id
       LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
      pageValues
    );

    const matches = await addCompetitionNames(result.rows);
    res.json({
      ok: true,
      total: Number(countResult.rows[0].total),
      count: result.rowCount,
      limit,
      offset,
      live: filter === "live",
      filter,
      query: q || null,
      matches
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/matches/archive/horizontal?limit=100
router.get("/archive/horizontal", async (req, res, next) => {
  try {
    const limit = boundedInt(req.query.limit, 200, 1, 500);
    if (limit == null) return badQuery(res, "limit");

    const result = await pool.query(
      `WITH archive_points AS (
         SELECT p.id::text AS point_id, p.match_id, p.captured_at,
                p.phase, p.match_minute, p.score, p.state
           FROM match_archive_points p
          WHERE p.phase = 'live'
            AND p.state->>'confirmedLive' = 'true'
       ),
       latest_matches AS (
         SELECT m.id AS match_id, m.updated_at AS last_updated_at
           FROM matches m
          WHERE m.status = '1'
            AND m.starts_at IS NOT NULL
            AND m.starts_at <= NOW()
            AND m.live_started_at IS NOT NULL
            AND m.live_started_at <= NOW()
            AND NOT EXISTS (
              SELECT 1
                FROM events ended
               WHERE ended.match_id = m.id
                 AND ended.event_type = 'match_ended'
            )
            AND m.updated_at >= NOW() - INTERVAL '2 minutes'
          ORDER BY m.updated_at DESC NULLS LAST, m.id
          LIMIT $1
       )
       SELECT m.id,
              COALESCE(m.starts_at, NULLIF(m.raw->>'startsAt','')::timestamptz) AS starts_at,
              m.competition, m.home, m.away, m.status,
              m.score, m.score_ht, m.score_ft,
              COALESCE(
                jsonb_agg(
                  jsonb_build_object(
                    'pointId', p.point_id, 'capturedAt', p.captured_at,
                    'phase', p.phase, 'minute', p.match_minute,
                    'score', p.score, 'state', p.state
                  ) ORDER BY p.captured_at, p.point_id
                ) FILTER (WHERE p.point_id IS NOT NULL),
                '[]'::jsonb
              ) AS timeline
         FROM latest_matches lm
         JOIN matches m ON m.id = lm.match_id
         LEFT JOIN archive_points p ON p.match_id = lm.match_id
          AND p.captured_at >= m.live_started_at
        GROUP BY m.id, lm.last_updated_at
        ORDER BY lm.last_updated_at DESC NULLS LAST, m.id`,
      [limit]
    );

    const competitionMap = await getCompetitionMap();
    res.json({
      ok: true,
      layout: "one-match-per-row; one-timeline-point-per-horizontal-column",
      fixedColumns: ["date", "startTime", "league", "home", "away", "score"],
      timelineColumns: ["liveSequence", "score", "odds", "stats"],
      count: result.rowCount,
      rows: result.rows.map(row => {
        let liveSequence = 0;
        const timeline = row.timeline.map(point => {
          liveSequence += 1;
          const capturedAt = point.capturedAt;
          const columnKey = "LIVE|" + liveSequence;
          return {
            id: point.pointId, columnKey,
            header: "DK" + liveSequence,
            capturedAt, phase: point.phase,
            liveSequence,
            minute: point.minute,
            score: point.score,
            odds: point.state?.odds || {},
            stats: point.state?.stats || {},
            value: [
              "MS " + (point.state?.odds?.ms || []).join("-"),
              "İY " + (point.state?.odds?.iy || []).join("-"),
              "AÜ2.5 " + (point.state?.odds?.au25 || []).join("-"),
              "KG " + (point.state?.odds?.kg || []).join("-"),
              "SKOR " + (point.score || "-"),
              "KORNER " + (point.state?.stats?.available?.corners ? (point.state?.stats?.home?.corners ?? 0) + "-" + (point.state?.stats?.away?.corners ?? 0) : "—"),
              "KART " + (point.state?.stats?.available?.cards ? (point.state?.stats?.home?.yellowCards ?? 0) + "/" + (point.state?.stats?.home?.redCards ?? 0) + "-" + (point.state?.stats?.away?.yellowCards ?? 0) + "/" + (point.state?.stats?.away?.redCards ?? 0) : "—"),
              "ASİST " + (point.state?.stats?.available?.assists ? (point.state?.stats?.home?.assists ?? 0) + "-" + (point.state?.stats?.away?.assists ?? 0) : "—"),
              "FAUL " + (point.state?.stats?.available?.fouls ? (point.state?.stats?.home?.fouls ?? 0) + "-" + (point.state?.stats?.away?.fouls ?? 0) : "—"),
              "KURTARIŞ " + (point.state?.stats?.available?.saves ? (point.state?.stats?.home?.saves ?? 0) + "-" + (point.state?.stats?.away?.saves ?? 0) : "—")
            ].join(" | ")
          };
        });
        return {
          id: row.id,
          date: row.starts_at ? new Date(row.starts_at).toLocaleDateString("tr-TR") : null,
          startTime: row.starts_at ? new Date(row.starts_at).toLocaleTimeString("tr-TR", {hour:"2-digit",minute:"2-digit"}) : null,
          league: competitionMap.get(Number(row.competition)) || row.competition,
          home: row.home, away: row.away,
          score: row.score_ft || row.score || row.score_ht || null,
          timeline
        };
      })
    });
  } catch (error) { next(error); }
});

// GET /api/matches/:id/timeline
router.get("/:id/timeline", async (req, res, next) => {
  try {
    const limit = boundedInt(req.query.limit, 1000, 1, 5000);
    if (limit == null) return badQuery(res, "limit");

    const match = await pool.query("SELECT id FROM matches WHERE id=$1", [String(req.params.id)]);
    if (!match.rowCount) {
      return res.status(404).json({ ok: false, error: "match_not_found" });
    }

    const result = await pool.query(
      `SELECT id,match_id,bri,event_type,minute,period,provider,
              collected_at,first_collected_at,last_collected_at,payload
       FROM events
       WHERE match_id=$1
         AND (payload->>'_doc' IS NULL OR payload->>'_doc' = 'event')
       ORDER BY collected_at ASC NULLS LAST, id ASC
       LIMIT $2`,
      [String(req.params.id), limit]
    );

    res.json({
      ok: true,
      matchId: String(req.params.id),
      count: result.rowCount,
      events: result.rows.map(normalizeTimelineEvent)
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/matches/:id/odds
router.get("/:id/odds", async (req, res, next) => {
  try {
    const limit = boundedInt(req.query.limit, 1000, 1, 5000);
    if (limit == null) return badQuery(res, "limit");

    const match = await pool.query("SELECT id FROM matches WHERE id=$1", [String(req.params.id)]);
    if (!match.rowCount) {
      return res.status(404).json({ ok: false, error: "match_not_found" });
    }

    const result = await pool.query(
      `SELECT key,match_id,captured_at,odds
       FROM (
         SELECT key,match_id,captured_at,odds
         FROM odds_snapshots
         WHERE match_id=$1
         ORDER BY captured_at DESC
         LIMIT $2
       ) recent
       ORDER BY captured_at ASC`,
      [String(req.params.id), limit]
    );

    res.json({
      ok: true,
      matchId: String(req.params.id),
      count: result.rowCount,
      snapshots: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/matches/:id
router.get("/:id", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id,bri,home,away,competition,status,minute,score,starts_at,odds,created_at,updated_at
       FROM matches WHERE id=$1`,
      [String(req.params.id)]
    );
    if (!result.rowCount) {
      return res.status(404).json({ ok: false, error: "match_not_found" });
    }

    const [match] = await addCompetitionNames(result.rows);
    res.json({ ok: true, match });
  } catch (error) {
    next(error);
  }
});

export const statsRouter = Router();
statsRouter.get("/", async (_req, res, next) => {
  try {
    const [counts, recent, polls] = await Promise.all([
      pool.query(`SELECT
        COUNT(*)::bigint AS matches,
        COUNT(*) FILTER (WHERE status='1' AND starts_at <= NOW())::bigint AS live_matches,
        COUNT(*) FILTER (WHERE status='0')::bigint AS pre_match
        FROM matches`),
      pool.query(`SELECT
        COUNT(*) FILTER (WHERE last_collected_at >= NOW()-INTERVAL '10 minutes')::bigint AS events_10m,
        COUNT(DISTINCT match_id) FILTER (WHERE last_collected_at >= NOW()-INTERVAL '10 minutes')::bigint AS event_matches_10m
        FROM events`).then(async eventCounts => {
          const oddsCounts = await pool.query(`SELECT
            COUNT(*) FILTER (WHERE captured_at >= NOW()-INTERVAL '10 minutes')::bigint AS odds_snapshots_10m,
            COUNT(DISTINCT match_id) FILTER (WHERE captured_at >= NOW()-INTERVAL '10 minutes')::bigint AS odds_matches_10m
            FROM odds_snapshots`);
          return { ...eventCounts.rows[0], ...oddsCounts.rows[0] };
        }),
      pool.query(`SELECT DISTINCT ON (poll_type)
          poll_type,started_at,completed_at,payload
        FROM polls
        WHERE poll_type IS NOT NULL
        ORDER BY poll_type,completed_at DESC NULLS LAST
      `)
    ]);

    res.json({
      ok: true,
      counts: {
        matches: Number(counts.rows[0].matches),
        liveMatches: Number(counts.rows[0].live_matches),
        preMatch: Number(counts.rows[0].pre_match)
      },
      last10Minutes: {
        events: Number(recent.events_10m),
        eventMatches: Number(recent.event_matches_10m),
        oddsSnapshots: Number(recent.odds_snapshots_10m),
        oddsMatches: Number(recent.odds_matches_10m)
      },
      latestPolls: polls.rows
    });
  } catch (error) {
    next(error);
  }
});

export default router;
