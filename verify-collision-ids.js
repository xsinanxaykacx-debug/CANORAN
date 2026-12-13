import "dotenv/config";
import { pool } from "../src/db/pool.js";
const c=await pool.connect();
try {
 const q=await c.query(`
 SELECT
  COUNT(*) FILTER (WHERE id LIKE 'legacy:%') AS legacy_event_count,
  COUNT(*) FILTER (WHERE id LIKE '%|%') AS pipe_id_count,
  COUNT(*) FILTER (WHERE id LIKE '%:%') AS colon_id_count,
  COUNT(*) FILTER (WHERE id LIKE 'legacy:%' AND id IN (SELECT event_id FROM event_versions)) AS legacy_events_referenced_by_versions,
  COUNT(*) FILTER (WHERE id LIKE 'legacy:%' AND id NOT IN (SELECT event_id FROM event_versions)) AS legacy_events_without_versions
 FROM events`);
 console.log("EVENT_ID_FORMAT",q.rows[0]);
 const v=await c.query(`
 SELECT COUNT(*) AS legacy_version_count,
        COUNT(*) FILTER (WHERE e.id IS NULL) AS orphan_legacy_versions,
        COUNT(*) FILTER (WHERE e.id IS NOT NULL AND e.match_id<>v.match_id) AS wrong_match_legacy_versions
 FROM event_versions v
 LEFT JOIN events e ON e.id=v.event_id
 WHERE v.event_id LIKE 'legacy:%'`);
 console.log("LEGACY_VERSION_LINKS",v.rows[0]);
 const sample=await c.query(`
 SELECT e.id,e.match_id,e.bri,COUNT(v.key)::int AS version_count
 FROM events e LEFT JOIN event_versions v ON v.event_id=e.id
 WHERE e.id LIKE 'legacy:%'
 GROUP BY e.id,e.match_id,e.bri ORDER BY e.id LIMIT 8`);
 console.log("SAMPLE",sample.rows);
 const cols=await c.query(`
 SELECT column_name,data_type
 FROM information_schema.columns
 WHERE table_schema='public' AND table_name='migration_errors'
 ORDER BY ordinal_position`);
 console.log("MIGRATION_ERRORS_COLUMNS",cols.rows);
} finally {c.release();await pool.end();}
