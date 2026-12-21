import { PgBoss } from "pg-boss";
import { url } from "./db.mjs";

// Cola dentro del mismo Postgres: no hace falta Redis.
export async function queue() {
  const boss = new PgBoss({ connectionString: url, max: 3 });
  boss.on("error", (err) => console.error("cola:", err.message));
  await boss.start();
  await boss.createQueue("trabajos", { retryLimit: 2, retryDelay: 1 });
  return boss;
}
