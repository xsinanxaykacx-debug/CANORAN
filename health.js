import { Router } from "express";
import { pool } from "../db/pool.js";
const router = Router();
router.get("/", async (_req, res) => {
  try {
    const result = await pool.query("SELECT NOW() AS database_time");
    res.json({ ok: true, service: "CANLIORANARSIVI", db: "connected", database: "connected", databaseTime: result.rows[0].database_time });
  } catch (error) {
    res.status(503).json({ ok: false, service: "CANLIORANARSIVI", database: "disconnected", error: error.message });
  }
});
export default router;
