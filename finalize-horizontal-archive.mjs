import {readFile,writeFile,unlink} from "node:fs/promises";
const schemaUrl=new URL("../src/db/schema.sql",import.meta.url);
let schema=await readFile(schemaUrl,"utf8");
if(!schema.includes("CREATE TABLE IF NOT EXISTS match_archive_points")) {
 schema += "\n\nCREATE TABLE IF NOT EXISTS match_archive_points (\n  id BIGSERIAL PRIMARY KEY,\n  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE RESTRICT,\n  captured_at TIMESTAMPTZ NOT NULL,\n  phase TEXT NOT NULL CHECK (phase IN ('prematch','live','finished')),\n  match_minute INTEGER,\n  score TEXT,\n  signature TEXT NOT NULL,\n  state JSONB NOT NULL DEFAULT '{}'::jsonb\n);\nCREATE INDEX IF NOT EXISTS match_archive_points_match_time ON match_archive_points(match_id,captured_at ASC,id ASC);\nCREATE INDEX IF NOT EXISTS match_archive_points_time ON match_archive_points(captured_at DESC);\n";
 await writeFile(schemaUrl,schema,"utf8");
}
const root=new URL("../",import.meta.url);
const temporary=[
"scripts/diagnose-archive-shape.mjs","scripts/diagnose-market-codes.mjs",
"scripts/inspect-market-config-live.mjs","scripts/filter-market-config.mjs",
"scripts/verify-market-st-mapping.mjs","scripts/patch-horizontal-archive.mjs",
"scripts/patch-change-only-odds.mjs","scripts/finish-horizontal-patch.mjs",
"scripts/insert-archive-call.mjs","scripts/finalize-archive-corrections.mjs",
"scripts/test-horizontal-archive.mjs","scripts/patch-horizontal-response.mjs",
"scripts/last-check-archive.mjs","scripts/refine-archive-schedule.mjs"
];
for(const f of temporary){try{await unlink(new URL(f,root));}catch{}}
console.log("Main schema updated; temporary diagnostics removed.");
