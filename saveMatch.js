import { pool } from "../db/pool.js";

export async function saveMatch(match) {
  if (!match || match.id == null) throw new TypeError("match.id is required");
  const id = String(match.id);
  const bri = match.bri == null ? null : Number(match.bri);
  if (bri !== null && (!Number.isSafeInteger(bri) || bri <= 0)) throw new TypeError("match.bri must be a positive integer");
  const result = await pool.query(
    `INSERT INTO matches (id,bri,home,away,competition,status,minute,score,starts_at,odds,raw,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,NOW())
     ON CONFLICT (id) DO UPDATE SET
       bri=COALESCE(EXCLUDED.bri,matches.bri),
       home=COALESCE(EXCLUDED.home,matches.home),
       away=COALESCE(EXCLUDED.away,matches.away),
       competition=COALESCE(EXCLUDED.competition,matches.competition),
       status=COALESCE(EXCLUDED.status,matches.status),
       minute=COALESCE(EXCLUDED.minute,matches.minute),
       score=COALESCE(EXCLUDED.score,matches.score),
       starts_at=COALESCE(EXCLUDED.starts_at,matches.starts_at),
       odds=CASE WHEN EXCLUDED.odds='{}'::jsonb THEN matches.odds ELSE EXCLUDED.odds END,
       raw=EXCLUDED.raw, updated_at=NOW()
     RETURNING id,bri`,
    [id,bri,match.homeTeam ?? match.home ?? null,match.awayTeam ?? match.away ?? null,
     match.competition ?? match.league ?? null,match.status ?? null,
     Number.isFinite(Number(match.minute)) ? Number(match.minute) : null,
     typeof match.score === "string" && /^\d{1,2}\s*[-–:]\s*\d{1,2}$/.test(match.score.trim()) ? match.score.trim().replace(/[–:]/, "-") : null,match.startsAt ?? match.starts_at ?? null,
     JSON.stringify(match.odds ?? {}),JSON.stringify(match)]
  );
  return result.rows[0];
}


