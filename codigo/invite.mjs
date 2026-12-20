import { APIError } from "better-auth/api";

const owner = () => (process.env.OWNER_EMAIL || "").trim().toLowerCase();
export const isOwner = (email) => !!owner() && email.toLowerCase() === owner();

export const invitationsSql = "create table if not exists invitations (email text primary key, created_at timestamptz not null default now())";

// Registro solo por invitación: el correo del dueño y los que él invite.
export function inviteOnly(pool) {
  return {
    user: {
      create: {
        before: async (user) => {
          if (isOwner(user.email)) return;
          const r = await pool.query("select 1 from invitations where email=$1", [user.email.toLowerCase()]);
          if (!r.rowCount) throw new APIError("FORBIDDEN", { message: "Registro solo por invitación" });
        },
      },
    },
  };
}
