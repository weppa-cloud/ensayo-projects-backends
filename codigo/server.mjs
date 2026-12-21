import { createServer } from "node:http";
import { betterAuth } from "better-auth";
import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import { getMigrations } from "better-auth/db/migration";
import { pool } from "./db.mjs";
import { queue } from "./queue.mjs";
import { createInvite, inviteOnly, invitationsSql, isOwner } from "./invite.mjs";

const auth = betterAuth({
  database: pool,
  emailAndPassword: { enabled: true },
  databaseHooks: inviteOnly(pool),
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
});
await (await getMigrations(auth.options)).runMigrations();
await pool.query(invitationsSql);
await pool.query(`create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user"(id) on delete cascade,
  input text not null,
  status text not null default 'pendiente',
  result jsonb,
  created_at timestamptz not null default now())`);
const q = await queue();
const authHandler = toNodeHandler(auth);
const send = (res, code, body) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));

const server = createServer(async (req, res) => {
  try {
    if (req.url.startsWith("/api/auth/")) return authHandler(req, res);
    if (req.url === "/health" || req.url === "/") {
      await pool.query("select 1");
      return send(res, 200, { ok: true });
    }
    const [, root, id] = req.url.split("/");
    if (root === "invitations" && req.method === "POST") {
      const s = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
      if (!s) return send(res, 401, { error: "Inicia sesión" });
      if (!isOwner(s.user.email)) return send(res, 403, { error: "Solo el dueño invita" });
      let raw = "";
      for await (const c of req) if ((raw += c).length > 1e4) return send(res, 413, { error: "Muy grande" });
      const email = String(JSON.parse(raw || "{}").email || "").toLowerCase();
      if (!email) return send(res, 400, { error: "Falta email" });
      // El token se muestra una sola vez: el dueño se lo pasa a quien invita; va en la cabecera x-signup-token del alta.
      const token = await createInvite(pool, email);
      return send(res, 201, { invitado: email, token });
    }
    if (root !== "jobs") return send(res, 404, { error: "No existe" });
    const s = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!s) return send(res, 401, { error: "Inicia sesión" });
    if (req.method === "POST" && !id) {
      let raw = "";
      for await (const c of req) if ((raw += c).length > 1e5) return send(res, 413, { error: "Muy grande" });
      const { input } = JSON.parse(raw || "{}");
      if (!input) return send(res, 400, { error: "Falta input" });
      const { rows } = await pool.query("insert into jobs(user_id,input) values($1,$2) returning id,status", [s.user.id, input]);
      await q.send("trabajos", { id: rows[0].id });
      return send(res, 202, rows[0]);
    }
    const sql = `select id,input,status,result from jobs where user_id=$1${id ? " and id::text=$2" : ""} order by created_at`;
    const { rows } = await pool.query(sql, id ? [s.user.id, id] : [s.user.id]);
    if (req.method === "DELETE" && id) {
      const r = await pool.query("delete from jobs where user_id=$1 and id::text=$2", [s.user.id, id]);
      return send(res, r.rowCount ? 200 : 404, { borrados: r.rowCount });
    }
    if (id && !rows[0]) return send(res, 404, { error: "No existe" });
    return send(res, 200, id ? rows[0] : rows);
  } catch (err) {
    console.error(err.message);
    send(res, 500, { error: "Error interno" });
  }
}).listen(8080, () => console.log("api=ok"));

// SIGTERM (Kubernetes al reemplazar o parar el pod): deja de aceptar, termina lo que va y sale; tope de 5 s.
process.on("SIGTERM", () => {
  setTimeout(() => process.exit(0), 5000).unref();
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
});
