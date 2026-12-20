import { auth } from "../../../../lib/auth.js";
import { pool } from "../../../../lib/db.js";

async function run(req, params, sql, extra) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s) return Response.json({ error: "Inicia sesión" }, { status: 401 });
  const { id } = await params;
  const r = await pool.query(sql, [id, s.user.id, ...extra]);
  return r.rowCount ? Response.json(r.rows[0]) : Response.json({ error: "No existe" }, { status: 404 });
}

export async function PATCH(req, { params }) {
  const { done } = await req.json();
  return run(req, params, "update tasks set done=$3 where id=$1 and user_id=$2 returning id,title,done", [!!done]);
}

export function DELETE(req, { params }) {
  return run(req, params, "delete from tasks where id=$1 and user_id=$2 returning id", []);
}
