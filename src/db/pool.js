import pg from "pg";
import "dotenv/config";
const { Pool } = pg;
const ssl = process.env.PGSSL === "true" ? { rejectUnauthorized: false } : false;
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
pool.on("error", (err) => console.error("[PG_POOL]", err.message));
