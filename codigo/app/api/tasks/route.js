import { auth } from "../../../lib/auth.js";
import { pool } from "../../../lib/db.js";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s) return Response.json({ error: "Inicia sesión" }, { status: 401 });
  const r = await pool.query("select id,title,done from tasks where user_id=$1 order by created_at", [s.user.id]);
  return Response.json(r.rows);
}

export async function POST(req) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s) return Response.json({ error: "Inicia sesión" }, { status: 401 });
  const { title } = await req.json();
  if (!title) return Response.json({ error: "Falta title" }, { status: 400 });
  const r = await pool.query("insert into tasks(user_id,title) values($1,$2) returning id,title,done", [s.user.id, title]);
  return Response.json(r.rows[0], { status: 201 });
}
