// Ejecuta las funciones de Lovable. Lo arranca server.ts sin claves; la sesión ya viene comprobada (x-user-id).
type Handler = (r: Request) => Response | Promise<Response>;
const functions = new Map<string, Handler>();
const serve = Deno.serve;
const fdir = new URL("./functions/", import.meta.url);
try {
  for await (const f of Deno.readDir(fdir)) {
    if (!f.isDirectory || f.name.startsWith("_")) continue;
    (Deno as any).serve = (a: any, b?: any) => { functions.set(f.name, typeof a === "function" ? a : b ?? a.handler); return {}; };
    try { await import(new URL(`${f.name}/index.ts`, fdir).href); } catch (e: any) { console.error(`función ${f.name}: ${e.message}`); }
  }
} finally { (Deno as any).serve = serve; }

serve({ port: 3002, hostname: "127.0.0.1" }, async (req) => {
  const f = functions.get(new URL(req.url).pathname.split("/")[3]);
  if (!f) return new Response("no existe", { status: 404 });
  try { return await f(req); }
  catch (e: any) { console.error(e.message); return Response.json({ message: "error en la función" }, { status: 500 }); }
});
