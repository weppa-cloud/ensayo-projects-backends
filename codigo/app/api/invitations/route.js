import { auth } from "../../../lib/auth.js";
import { pool } from "../../../lib/db.js";
import { isOwner } from "../../../lib/invite.js";

export async function POST(req) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s) return Response.json({ error: "Inicia sesión" }, { status: 401 });
  if (!isOwner(s.user.email)) return Response.json({ error: "Solo el dueño invita" }, { status: 403 });
  const { email } = await req.json();
  if (!email) return Response.json({ error: "Falta email" }, { status: 400 });
  await pool.query("insert into invitations(email) values($1) on conflict do nothing", [email.toLowerCase()]);
  return Response.json({ invitado: email.toLowerCase() }, { status: 201 });
}
