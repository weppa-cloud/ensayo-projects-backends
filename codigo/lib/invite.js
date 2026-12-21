import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { APIError } from "better-auth/api";

const owner = () => (process.env.OWNER_EMAIL || "").trim().toLowerCase();
export const isOwner = (email) => !!owner() && email.toLowerCase() === owner();

// Largo mínimo del token de arranque del dueño: lo escribe él mismo en el formulario de claves de la app.
export const MIN_BOOTSTRAP = 24;
export const INVITE_DAYS = 7;

// Una fila por invitación: solo el hash del token, atado al correo invitado, de un solo uso y con vencimiento.
export const invitationsSql = `create table if not exists invitation_tokens (
  token_hash text primary key,
  email text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now())`;

const sha = (s) => createHash("sha256").update(String(s)).digest();

// Comparación en tiempo constante: ambos lados se reducen a 32 bytes antes de comparar.
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

// Token de arranque del dueño: sin configurar (o más corto que el mínimo) nadie se registra como dueño.
export function bootstrapOk(given, expected = process.env.BOOTSTRAP_TOKEN) {
  if (typeof expected !== "string" || expected.length < MIN_BOOTSTRAP) return false;
  if (typeof given !== "string" || !given) return false;
  return same(given, expected);
}

// Invitación: 32 bytes aleatorios; se devuelve una vez y solo queda su hash.
export async function createInvite(pool, email, days = INVITE_DAYS) {
  const token = randomBytes(32).toString("base64url");
  await pool.query(
    "insert into invitation_tokens(token_hash, email, expires_at) values($1, $2, now() + make_interval(days => $3::int))",
    [sha(token).toString("hex"), String(email).trim().toLowerCase(), days],
  );
  return token;
}

// Consume la invitación de forma atómica: un solo UPDATE con todas las condiciones. Dos altas con el mismo token: entra una.
export async function consumeInvite(pool, email, token) {
  if (typeof token !== "string" || !token || token.length > 128) return false;
  const r = await pool.query(
    "update invitation_tokens set used_at = now() where token_hash = $1 and email = $2 and used_at is null and expires_at > now()",
    [sha(token).toString("hex"), String(email).trim().toLowerCase()],
  );
  return r.rowCount === 1;
}

// El token viaja en la cabecera x-signup-token de la llamada de alta.
const tokenFrom = (ctx) => ctx?.request?.headers?.get?.("x-signup-token") ?? ctx?.headers?.get?.("x-signup-token") ?? "";

// Registro cerrado: el dueño con su token de arranque; los demás, con una invitación propia y vigente.
// Nunca se decide por el correo escrito en el alta.
export function inviteOnly(pool) {
  return {
    user: {
      create: {
        before: async (user, ctx) => {
          const token = tokenFrom(ctx);
          const ok = isOwner(user.email) ? bootstrapOk(token) : await consumeInvite(pool, user.email, token);
          if (!ok) throw new APIError("FORBIDDEN", { message: "Registro solo por invitación" });
        },
      },
    },
  };
}
