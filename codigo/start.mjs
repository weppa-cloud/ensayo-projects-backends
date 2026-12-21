// app-custom corre un solo comando: API y worker en el mismo contenedor; si uno cae, cae el pod.
import { fork } from "node:child_process";
const hijos = ["server.mjs", "worker.mjs"].map((f) => fork(new URL(f, import.meta.url)));
let parando = false, vivos = hijos.length;
hijos.forEach((h) => h.on("exit", (c) => {
  if (!parando) return process.exit(c ?? 1);
  if (--vivos === 0) process.exit(0);
}));
// SIGTERM: se reenvía a los dos y se sale cuando ambos cerraron (el tope de cada uno es de 5 s).
process.on("SIGTERM", () => {
  parando = true;
  hijos.forEach((h) => h.kill("SIGTERM"));
  setTimeout(() => process.exit(0), 8000).unref();
});
