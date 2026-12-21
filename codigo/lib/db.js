import pg from "pg";

export function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const e = encodeURIComponent;
  const { DATABASE_USER: u, DATABASE_PASSWORD: p, DATABASE_HOST: h, DATABASE_NAME: d } = process.env;
  return `postgresql://${e(u || "")}:${e(p || "")}@${h || "localhost"}:5432/${e(d || "")}`;
}

export const pool = globalThis.pool ?? (globalThis.pool = new pg.Pool({ connectionString: databaseUrl(), max: 5 }));
