// app-custom corre un solo comando: API y worker en el mismo contenedor; si uno cae, cae el pod.
import { fork } from "node:child_process";
for (const f of ["server.mjs", "worker.mjs"]) fork(new URL(f, import.meta.url)).on("exit", (c) => process.exit(c ?? 1));
