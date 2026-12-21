export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getMigrations } = await import("better-auth/db/migration");
  const { auth } = await import("./lib/auth.js");
  const { pool } = await import("./lib/db.js");
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  const { invitationsSql } = await import("./lib/invite.js");
  await pool.query(invitationsSql);
  await pool.query(`create table if not exists tasks (
    id uuid primary key default gen_random_uuid(),
    user_id text not null references "user"(id) on delete cascade,
    title text not null,
    done boolean not null default false,
    created_at timestamptz not null default now())`);
  console.log("migraciones=ok");
}
