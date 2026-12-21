import pg from "pg";

// Igual que una exportación de Replit: solo mira DATABASE_URL.
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set");

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export async function initSchema() {
  await pool.query(`CREATE TABLE IF NOT EXISTS uploads (
    id serial PRIMARY KEY, user_id text NOT NULL, name text NOT NULL,
    stored text NOT NULL, size int NOT NULL, created_at timestamptz DEFAULT now())`);
}
