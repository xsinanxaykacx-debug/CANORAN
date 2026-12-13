import "dotenv/config";
import { pool } from "../src/db/pool.js";
import QueryStream from "pg-query-stream";

const client = await pool.connect();

try {
  const query = new QueryStream(`
    SELECT id, match_id, captured_at, phase, match_minute
    FROM match_archive_points
    ORDER BY match_id, captured_at, id
  `, [], { batchSize: 500 });

  const stream = client.query(query);
  let count = 0;

  for await (const row of stream) {
    count++;

    if (count <= 3) {
      console.log("[ÖRNEK]", row);
    }

    if (count >= 100) break;
  }

  console.log("[STREAM TEST] Başarılı:", count, "kayıt");
} catch (error) {
  console.error("[STREAM TEST HATA]", error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
