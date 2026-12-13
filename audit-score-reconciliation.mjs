import { pool } from "../src/db/pool.js";

const scoreOf = (obj) => {
  const r = obj?.result ?? obj?.periodscore;
  if (!r) return null;

  const home = Number(r.home);
  const away = Number(r.away);

  if (
    !Number.isInteger(home) || !Number.isInteger(away) ||
    home < 0 || away < 0 || home > 99 || away > 99
  ) return null;

  return `${home}-${away}`;
};

const labelOf = (p) =>
  String(p?.name ?? p?.matchStatus?.name ?? "").trim();

const isFirstHalf = (e) => {
  const p = e.payload ?? {};
  const label = labelOf(p);
  return (
    Number(p.periodnumber ?? p.period ?? e.period) === 1 &&
    /^1\.?\s*devre$/i.test(label)
  );
};

const isPenaltyOrExtra = (label) =>
  /penalt|uzatma/i.test(label);

const print = (title, value) => {
  console.log(`\n========== ${title} ==========`);
  console.log(JSON.stringify(value, null, 2));
};

try {
  const result = await pool.query(`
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
    WHERE e.event_type IN (
      'goal',
      'periodscore',
      'match_ended',
      'canceled_event',
      'penalty',
      'penalty_missed',
      'penalty_rewarded'
    )
    ORDER BY e.match_id, e.collected_at
  `);

  const matches = new Map();

  for (const e of result.rows) {
    if (!matches.has(e.match_id)) {
      matches.set(e.match_id, {
        id: e.match_id,
        home: e.home,
        away: e.away,
        goals: [],
        firstHalf: [],
        finals: [],
        otherPeriods: [],
        cancellations: []
      });
    }

    const m = matches.get(e.match_id);
    const p = e.payload ?? {};
    const label = labelOf(p);
    const score = scoreOf(p);

    if (e.event_type === "goal") {
      m.goals.push({
        score,
        minute: Number(p.time ?? e.minute),
        penalty: p.penalty === true,
        ownGoal: p.owngoal === true,
        disabled: Number(p.disabled ?? 0),
        eventId: p._id ?? null,
        collectedAt: e.collected_at
      });
    }

    if (e.event_type === "periodscore") {
      const item = {
        score,
        label,
        period: Number(p.periodnumber ?? p.period ?? e.period),
        collectedAt: e.collected_at
      };

      if (isFirstHalf(e)) m.firstHalf.push(item);
      else m.otherPeriods.push(item);
    }

    if (e.event_type === "match_ended") {
      m.finals.push({
        score,
        label,
        collectedAt: e.collected_at
      });
    }

    if (
      /cancel|iptal|void|disallow/i.test(
        `${e.event_type} ${label} ${p.type ?? ""}`
      )
    ) {
      m.cancellations.push({
        eventType: e.event_type,
        label,
        minute: e.minute,
        payload: p
      });
    }
  }

  const summary = {
    matches_with_events: matches.size,
    matches_with_goal: 0,
    matches_with_valid_first_half: 0,
    matches_with_match_ended: 0,
    matches_with_both_first_half_and_final: 0,
    matches_with_valid_regular_goal_timeline: 0,
    matches_goal_final_match: 0,
    matches_goal_final_conflict: 0,
    matches_with_penalty_or_extra_period: 0,
    matches_with_multiple_final_candidates: 0,
    matches_with_duplicate_goal_event_ids: 0,
    matches_with_cancellation_events: 0
  };

  const samples = {
    goalFinalConflicts: [],
    goalFinalMatches: [],
    multipleFinals: [],
    penaltyExtra: [],
    duplicateGoalIds: [],
    firstHalfAndFinal: [],
    cancellations: []
  };

  for (const m of matches.values()) {
    if (m.goals.length) summary.matches_with_goal++;

    if (m.firstHalf.some(x => x.score)) {
      summary.matches_with_valid_first_half++;
    }

    if (m.finals.some(x => x.score)) {
      summary.matches_with_match_ended++;
    }

    const firstHalves = [...new Set(
      m.firstHalf.map(x => x.score).filter(Boolean)
    )];

    const regularFinals = m.finals.filter(
      x => x.score && !isPenaltyOrExtra(x.label)
    );

    const specialFinals = m.finals.filter(
      x => x.score && isPenaltyOrExtra(x.label)
    );

    if (specialFinals.length) {
      summary.matches_with_penalty_or_extra_period++;
      if (samples.penaltyExtra.length < 20) {
        samples.penaltyExtra.push({
          id: m.id, home: m.home, away: m.away,
          specialFinals
        });
      }
    }

    if (regularFinals.length > 1) {
      const distinct = [...new Set(regularFinals.map(x => x.score))];
      if (distinct.length > 1) {
        summary.matches_with_multiple_final_candidates++;
        if (samples.multipleFinals.length < 20) {
          samples.multipleFinals.push({
            id: m.id, home: m.home, away: m.away,
            regularFinals
          });
        }
      }
    }

    if (firstHalves.length && regularFinals.length) {
      summary.matches_with_both_first_half_and_final++;
      if (samples.firstHalfAndFinal.length < 20) {
        samples.firstHalfAndFinal.push({
          id: m.id, home: m.home, away: m.away,
          firstHalf: m.firstHalf,
          final: regularFinals
        });
      }
    }

    // Gol olaylarında penaltı serisi, iptal edilmiş ve
    // devre dışı bırakılmış olaylar karşılaştırmaya alınmaz.
    const validGoals = m.goals
      .filter(g =>
        g.score &&
        !g.penalty &&
        g.disabled === 0 &&
        g.minute >= 0
      )
      .sort((a, b) =>
        new Date(a.collectedAt) - new Date(b.collectedAt)
      );

    const lastGoal = validGoals.at(-1);

    if (lastGoal && regularFinals.length) {
      summary.matches_with_valid_regular_goal_timeline++;

      const finalScores = [...new Set(
        regularFinals.map(x => x.score)
      )];

      if (finalScores.includes(lastGoal.score)) {
        summary.matches_goal_final_match++;
        if (samples.goalFinalMatches.length < 20) {
          samples.goalFinalMatches.push({
            id: m.id, home: m.home, away: m.away,
            lastGoal: lastGoal.score,
            finalScores
          });
        }
      } else {
        summary.matches_goal_final_conflict++;
        if (samples.goalFinalConflicts.length < 30) {
          samples.goalFinalConflicts.push({
            id: m.id, home: m.home, away: m.away,
            lastGoal,
            regularFinals
          });
        }
      }
    }

    const ids = m.goals.map(g => g.eventId).filter(Boolean);
    const duplicateIds = ids.filter(
      (id, index) => ids.indexOf(id) !== index
    );

    if (duplicateIds.length) {
      summary.matches_with_duplicate_goal_event_ids++;
      if (samples.duplicateGoalIds.length < 20) {
        samples.duplicateGoalIds.push({
          id: m.id,
          duplicateIds: [...new Set(duplicateIds)]
        });
      }
    }

    if (m.cancellations.length) {
      summary.matches_with_cancellation_events++;
      if (samples.cancellations.length < 20) {
        samples.cancellations.push({
          id: m.id, home: m.home, away: m.away,
          cancellations: m.cancellations
        });
      }
    }
  }

  print("1. GENEL ÖZET", summary);
  print("2. GOL VE MS SKORU ÇELİŞKİLERİ", samples.goalFinalConflicts);
  print("3. GOL VE MS SKORU EŞLEŞENLER", samples.goalFinalMatches);
  print("4. BİRDEN FAZLA MS ADAYI", samples.multipleFinals);
  print("5. PENALTI / UZATMA SONUÇLARI", samples.penaltyExtra);
  print("6. İY VE MS BİRLİKTE BULUNANLAR", samples.firstHalfAndFinal);
  print("7. TEKRAR EDEN GOL OLAY ID'LERİ", samples.duplicateGoalIds);
  print("8. İPTAL OLAYLARI", samples.cancellations);

  console.log("\nDENETİM TAMAMLANDI: Hiçbir kayıt değiştirilmedi.");
} catch (error) {
  console.error("DENETİM HATASI:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
