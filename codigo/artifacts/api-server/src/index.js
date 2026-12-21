import express from "express";
import multer from "multer";
import path from "node:path";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import { pool, initSchema } from "@workspace/db";

const port = Number(process.env.PORT);
if (!port) throw new Error("PORT environment variable is required");
const uploadDir = process.env.UPLOAD_DIR ?? "uploads";
mkdirSync(uploadDir, { recursive: true });
// Registro abierto: el cupo por usuario no basta, también hay un tope para todo el disco.
const userQuota = Number(process.env.UPLOAD_QUOTA_MB ?? 50) * 1024 * 1024;
const totalQuota = Number(process.env.UPLOAD_TOTAL_MB ?? 500) * 1024 * 1024;

const options = {
  database: pool,
  emailAndPassword: { enabled: true },
  // Detrás de Cloudflare, cf-connecting-ip no la puede inventar el visitante.
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] } },
};
const auth = betterAuth(options); // lee BETTER_AUTH_SECRET y BETTER_AUTH_URL
await (await getMigrations(options)).runMigrations();
await initSchema();

const app = express();
app.all("/api/auth/{*any}", toNodeHandler(auth)); // antes de express.json()
app.use(express.json());
app.get("/api/healthz", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});

async function requireUser(req, res, next) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: "unauthorized" });
  req.user = session.user;
  next();
}
const upload = multer({ dest: uploadDir, limits: { fileSize: 10 * 1024 * 1024 } });
app.post("/api/uploads", requireUser, upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "file required" });
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(1)"); // dos subidas a la vez no saltan el cupo
    const { rows: [used] } = await db.query(
      "SELECT coalesce(sum(size),0)::bigint AS total, coalesce(sum(size) FILTER (WHERE user_id=$1),0)::bigint AS mine FROM uploads",
      [req.user.id]);
    if (Number(used.mine) + req.file.size > userQuota || Number(used.total) + req.file.size > totalQuota) {
      await db.query("ROLLBACK");
      await unlink(req.file.path);
      return res.status(413).json({ error: "quota exceeded" });
    }
    const { rows } = await db.query(
      "INSERT INTO uploads (user_id,name,stored,size) VALUES ($1,$2,$3,$4) RETURNING id,name,size",
      [req.user.id, req.file.originalname, req.file.filename, req.file.size]);
    await db.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    await unlink(req.file.path).catch(() => {});
    throw error;
  } finally {
    db.release();
  }
});
app.get("/api/uploads", requireUser, async (req, res) => {
  const { rows } = await pool.query("SELECT id,name,size FROM uploads WHERE user_id=$1 ORDER BY id", [req.user.id]);
  res.json(rows);
});
app.get("/api/uploads/:id", requireUser, async (req, res) => {
  const { rows } = await pool.query("SELECT name,stored FROM uploads WHERE id=$1 AND user_id=$2", [Number(req.params.id) || 0, req.user.id]);
  if (!rows[0]) return res.status(404).json({ error: "not found" });
  res.download(path.resolve(uploadDir, rows[0].stored), rows[0].name);
});

// Cambio de migración: la misma API sirve el frontend compilado.
if (process.env.STATIC_DIR) {
  const dir = path.resolve(process.env.STATIC_DIR);
  app.use(express.static(dir));
  app.get("/{*any}", (req, res) =>
    req.path.startsWith("/api") ? res.status(404).json({ error: "not found" }) : res.sendFile(path.join(dir, "index.html")));
}
app.delete("/api/uploads/:id", requireUser, async (req, res) => {
  const { rows } = await pool.query("DELETE FROM uploads WHERE id=$1 AND user_id=$2 RETURNING stored", [Number(req.params.id) || 0, req.user.id]);
  if (!rows[0]) return res.status(404).json({ error: "not found" });
  await unlink(path.resolve(uploadDir, rows[0].stored)).catch(() => {});
  res.status(204).end();
});
app.use((error, _req, res, _next) => {
  if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "file too large" });
  console.error(error.message);
  res.status(error.status ?? 500).json({ error: "request failed" });
});
const server = app.listen(port, "0.0.0.0", () => console.log("listening", port));
process.on("SIGTERM", () => {
  setTimeout(() => process.exit(0), 5000).unref();
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
});
