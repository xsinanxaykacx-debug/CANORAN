export function validateEventIdentity({ match, event, timelineBri }) {
  if (!match?.id) return { ok: false, reason: "match-row-missing" };
  const dbBri = Number(match.bri);
  const routeBri = Number(timelineBri);
  if (!Number.isSafeInteger(dbBri) || dbBri <= 0) return { ok: false, reason: "match-bri-invalid" };
  if (!Number.isSafeInteger(routeBri) || routeBri !== dbBri) return { ok: false, reason: "timeline-bri-mismatch" };

  const payload = event && typeof event === "object" ? event : {};
  const candidates = ["matchid", "matchId", "sportradarId", "sportradar_id"]
    .map((key) => payload[key])
    .filter((value) => value !== undefined && value !== null && value !== "")
    .map(Number);
  if (candidates.some((value) => !Number.isSafeInteger(value) || value !== dbBri)) {
    return { ok: false, reason: "event-bri-conflict" };
  }
  const explicitId = payload.iddaaMatchId ?? payload.iddaa_match_id;
  if (explicitId != null && String(explicitId) !== String(match.id)) {
    return { ok: false, reason: "event-iddaa-id-conflict" };
  }
  return { ok: true, identitySource: candidates.length ? "event-payload" : "timeline-context" };
}
