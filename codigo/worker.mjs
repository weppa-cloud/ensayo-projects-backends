import { pool } from "./db.mjs";
import { queue } from "./queue.mjs";

// Aquí va la llamada al modelo del agente; el ejemplo cuenta palabras para probar sin claves externas.
const boss = await queue();
await boss.work("trabajos", { pollingIntervalSeconds: 0.5 }, async ([{ data }]) => {
  const { rows } = await pool.query("select input from jobs where id=$1", [data.id]);
  if (!rows[0]) return;
  const result = { palabras: rows[0].input.trim().split(/\s+/).length };
  await pool.query("update jobs set status='listo', result=$2 where id=$1", [data.id, result]);
  console.log(`trabajo=${data.id} listo`);
});
console.log("worker=ok");
