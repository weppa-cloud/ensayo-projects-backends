import pg from "pg";

const e = encodeURIComponent;
const { DATABASE_URL, DATABASE_USER: u, DATABASE_PASSWORD: p, DATABASE_HOST: h, DATABASE_NAME: d } = process.env;
export const url = DATABASE_URL || `postgresql://${e(u || "")}:${e(p || "")}@${h}:5432/${e(d || "")}`;
export const pool = new pg.Pool({ connectionString: url, max: 5 });
