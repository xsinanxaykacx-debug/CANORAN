import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db/pool.js";
const here = path.dirname(fileURLToPath(import.meta.url));
try {
  const sql = fs.readFileSync(path.join(here, "../src/db/schema.sql"), "utf8").replace(/^\uFEFF/, "");
  await pool.query(sql);
  console.log("[SCHEMA] applied");
} catch (error) {
  console.error("[SCHEMA] failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
