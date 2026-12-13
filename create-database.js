import "dotenv/config";
import pg from "pg";
const { Client } = pg;
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing");
const url = new URL(process.env.DATABASE_URL);
const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
url.pathname = "/postgres";
const client = new Client({ connectionString: url.toString(), ssl: false });
try {
  await client.connect();
  const exists = await client.query("SELECT 1 FROM pg_database WHERE datname=$1", [databaseName]);
  if (exists.rowCount) {
    console.log("[DB] database already exists:", databaseName);
  } else {
    await client.query("CREATE DATABASE " + '"' + databaseName.replace(/"/g, '""') + '"' + " OWNER " + '"' + decodeURIComponent(url.username).replace(/"/g, '""') + '"');
    console.log("[DB] created:", databaseName);
  }
} finally {
  await client.end();
}
