// Backend mínimo compatible con supabase-js: Better Auth + PostgREST + archivos + funciones.
import { betterAuth } from "npm:better-auth@1.7.31";
import { bearer } from "npm:better-auth@1.7.31/plugins";
import { getMigrations } from "npm:better-auth@1.7.31/db/migration";
import pg from "npm:pg@8.13.1";
import { SignJWT } from "npm:jose@5.9.6";

const env = (k: string, d?: string) => Deno.env.get(k) ?? d ?? (() => { throw new Error("falta " + k); })();
const db = { host: env("DATABASE_HOST"), user: env("DATABASE_USER", "app"), password: env("DATABASE_PASSWORD"), database: env("DATABASE_NAME", "app") };
const PUBLIC = env("PUBLIC_URL"), FILES = env("FILES_DIR", "/data/files"), ORIGINS = env("WEB_ORIGIN", "").split(",").filter(Boolean);
const MAX_BODY = Number(env("MAX_UPLOAD_MB", "10")) * 1024 * 1024;
const pool = new pg.Pool(db);
for (let i = 0; ; i++) { try { await pool.query("select 1"); break; } catch (e) { if (i > 60) throw e; await new Promise(r => setTimeout(r, 1000)); } }

await pool.query(await Deno.readTextFile(new URL("./base.sql", import.meta.url)));
await pool.query(`alter role authenticator password ${pg.escapeLiteral(db.password)}`);
const options = {
  baseURL: PUBLIC, secret: env("BETTER_AUTH_SECRET"), trustedOrigins: ORIGINS,
  database: new pg.Pool({ ...db, options: "-c search_path=better_auth" }),
  emailAndPassword: { enabled: true, disableSignUp: env("ALLOW_SIGNUP", "true") !== "true" }, plugins: [bearer()],
  // Límite de intentos (con NODE_ENV=production): solo cuenta por una cabecera que ponga el proxy, no el cliente.
  // Sin ella, todos comparten un mismo cupo.
  advanced: { database: { generateId: "uuid" as const }, ipAddress: { ipAddressHeaders: [env("CLIENT_IP_HEADER", "x-envoy-external-address")] } },
};
const auth = betterAuth(options);
await (await getMigrations(options)).runMigrations();
await pool.query(await Deno.readTextFile(new URL("./sync.sql", import.meta.url)));
// Migraciones de la app (supabase/migrations de Lovable), una vez cada una.
const dir = new URL("./migrations/", import.meta.url);
const names: string[] = [];
try { for await (const f of Deno.readDir(dir)) if (f.name.endsWith(".sql")) names.push(f.name); } catch { /* sin migraciones */ }
for (const n of names.sort()) {
  if ((await pool.query("select 1 from better_auth.app_migrations where name=$1", [n])).rowCount) continue;
  const c = await pool.connect();
  try { await c.query("begin"); await c.query(await Deno.readTextFile(new URL(n, dir))); await c.query("insert into better_auth.app_migrations values($1)", [n]); await c.query("commit"); }
  catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
await pool.query(await Deno.readTextFile(new URL("./rls.sql", import.meta.url)));
await pool.query("notify pgrst, 'reload schema'");

// PostgREST solo escucha en localhost; la clave de sus JWT nace en memoria.
const jwtSecret = crypto.randomUUID() + crypto.randomUUID();
const rest = new Deno.Command(env("POSTGREST_BIN", "postgrest"), { env: {
  PGRST_DB_URI: `postgres://authenticator@${db.host}:${env("PGPORT", "5432")}/${db.database}`, PGPASSWORD: db.password,
  PGRST_DB_SCHEMAS: "public", PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: jwtSecret,
  PGRST_SERVER_HOST: "127.0.0.1", PGRST_SERVER_PORT: "3001",
} }).spawn();
// Si PostgREST muere (o el puerto está ocupado), muere todo y se reinicia.
rest.status.then(() => Deno.exit(1));
for (const sig of ["SIGTERM", "SIGINT"] as const) Deno.addSignalListener(sig, () => { rest.kill(); Deno.exit(0); });

// Las funciones corren en otro proceso: sin claves en su entorno, sin leer fuera de functions/ y sin correr comandos.
const fdir = new URL("./functions/", import.meta.url).pathname, port = env("PORT", "8000");
const closed = ["127.0.0.1:3001", "localhost:3001", "0.0.0.0:3001", "[::1]:3001", `${db.host}:5432`].join(",");
function runFunctions() {
  new Deno.Command(Deno.execPath(), {
    args: ["run", "--no-prompt", "--no-lock", "--node-modules-dir=none", "--v8-flags=--max-old-space-size=256", "--allow-net", `--deny-net=${closed}`, "--allow-env",
      `--allow-read=${fdir},${new URL("./std-serve.ts", import.meta.url).pathname}`, new URL("./functions.ts", import.meta.url).pathname],
    clearEnv: true,
    env: { HOME: "/tmp", DENO_DIR: env("DENO_DIR", "/tmp/deno"), SUPABASE_URL: `http://127.0.0.1:${port}`, SUPABASE_ANON_KEY: "public" },
  }).spawn().status.then(() => setTimeout(runFunctions, 1000));
}
runFunctions();

const sign = (u: { id: string; email: string }) => new SignJWT({ sub: u.id, email: u.email, role: "authenticated" })
  .setProtectedHeader({ alg: "HS256" }).setExpirationTime("60s").sign(new TextEncoder().encode(jwtSecret));

/** SQL como el usuario de la petición: valen las políticas RLS de Lovable. */
async function asUser(user: { id: string; email: string } | undefined, sql: string, args: unknown[]) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${user ? "authenticated" : "anon"}`);
    await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(user ? { sub: user.id, email: user.email, role: "authenticated" } : {})]);
    const r = await c.query(sql, args); await c.query("commit"); return r;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

async function storage(req: Request, path: string, user?: { id: string; email: string }) {
  // Se decodifica antes de partir: "..%2F" no puede saltarse la comprobación.
  let [mode, ...rest] = path.split("/").map(decodeURIComponent).join("/").split("/");
  if (mode !== "public" && mode !== "authenticated") { rest = [mode, ...rest]; mode = ""; }
  const [bucket, ...parts] = rest, name = parts.join("/");
  if (!name || [bucket, ...parts].some(p => p === ".." || p === "." || p === "")) return Response.json({ message: "ruta no válida" }, { status: 400 });
  const disk = `${FILES}/${bucket}/${name}`;
  if (req.method === "POST") {
    if (!user) return Response.json({ message: "inicia sesión" }, { status: 401 });
    let body: Blob = await req.blob();
    const type = req.headers.get("content-type") ?? "";
    if (type.startsWith("multipart/")) {
      // storage-js manda el archivo en un campo sin nombre, que Deno descarta: se le pone uno.
      const bin = new Uint8Array(await body.arrayBuffer());
      let text = "";
      for (let i = 0; i < bin.length; i += 32768) text += String.fromCharCode(...bin.subarray(i, i + 32768));
      const raw = text.replace('name=""', 'name="f"');
      const bytes = Uint8Array.from(raw, ch => ch.charCodeAt(0));
      const form = await new Response(bytes, { headers: { "content-type": type } }).formData();
      body = [...form.values()].find(v => typeof v !== "string") as Blob;
    }
    // La fila se crea antes que el archivo: si RLS la niega, no se escribe nada.
    const r = await asUser(user, "insert into storage.objects(bucket_id,name,owner) values($1,$2,$3) returning id", [bucket, name, user?.id ?? null])
      .catch((e: any) => { if (e.code === "23505") throw Object.assign(new Error("Ya existe un archivo con ese nombre: usa otro nombre o bórralo antes"), { code: "DUP" }); throw e; });
    await Deno.mkdir(disk.slice(0, disk.lastIndexOf("/")), { recursive: true });
    await Deno.writeFile(disk, body.stream());
    return Response.json({ Id: r.rows[0].id, Key: `${bucket}/${name}` });
  }
  if (req.method !== "GET") return new Response(null, { status: 405 });
  const q = mode === "public"
    ? await pool.query("select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id where b.public and o.bucket_id=$1 and o.name=$2", [bucket, name])
    : await asUser(user, "select 1 from storage.objects where bucket_id=$1 and name=$2", [bucket, name]);
  if (!q.rowCount) return Response.json({ message: "Object not found" }, { status: 404 });
  return new Response((await Deno.open(disk)).readable, { headers: { "content-type": "application/octet-stream", "content-disposition": "attachment" } });
}

// App web del propio proyecto (web/ construida en la imagen): archivos estáticos y respaldo a index.html.
const pub = new URL("./public/", import.meta.url).pathname;
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", json: "application/json", woff2: "font/woff2" };
async function web(p: string): Promise<Response | null> {
  const parts = decodeURIComponent(p).split("/").filter(Boolean);
  if (parts.some(x => x === ".." || x === ".")) return null;
  const last = parts.at(-1) ?? "";
  const file = last.includes(".") ? parts.join("/") : "index.html";
  try {
    const ext = file.split(".").pop() ?? "";
    const headers: Record<string, string> = { "content-type": TYPES[ext] ?? "application/octet-stream", "x-content-type-options": "nosniff",
      "cache-control": file.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache" };
    if (ext === "html") headers["content-security-policy"] = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
    return new Response((await Deno.open(pub + file)).readable, { headers });
  } catch { return null; }
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url), p = url.pathname;
  if (p === "/health") { await pool.query("select 1"); return new Response("ok"); }
  if (p.startsWith("/api/auth/")) return auth.handler(req);
  // Fuera de /api/auth solo vale Bearer: una cookie enviada por otro sitio no abre sesión.
  const own = new Headers(req.headers);
  own.delete("cookie");
  const s = await auth.api.getSession({ headers: own }).catch(() => null);
  const user = s?.user;
  if (p.startsWith("/rest/v1/")) {
    const headers = new Headers(req.headers);
    for (const h of ["authorization", "apikey", "cookie", "host"]) headers.delete(h);
    if (user) headers.set("authorization", `Bearer ${await sign(user)}`);
    const r = await fetch(`http://127.0.0.1:3001${p.slice(8)}${url.search}`, { method: req.method, headers, body: req.body });
    return new Response(r.body, { status: r.status, headers: r.headers });
  }
  if (p.startsWith("/storage/v1/object/list/")) {
    if (!user) return Response.json({ message: "inicia sesión" }, { status: 401 });
    const b = await req.json().catch(() => ({})), prefix = String(b.prefix ?? "").replace(/^\/+|\/+$/g, "");
    const like = (prefix ? prefix.replace(/[%_\\]/g, "\\$&") + "/" : "") + "%";
    const q = await asUser(user, "select name, id, created_at, created_at as updated_at from storage.objects where bucket_id=$1 and name like $2 order by created_at desc limit $3 offset $4",
      [decodeURIComponent(p.slice(24)), like, Math.min(Number(b.limit) || 100, 1000), Number(b.offset) || 0]);
    return Response.json(q.rows.map(r => ({ ...r, name: prefix ? r.name.slice(prefix.length + 1) : r.name, metadata: null })));
  }
  if (p.startsWith("/storage/v1/object/")) return storage(req, p.slice(19), user);
  if (p.startsWith("/functions/v1/")) {
    if (!user) return Response.json({ message: "inicia sesión" }, { status: 401 });
    own.delete("host");
    own.set("x-user-id", user.id);
    const r = await fetch(`http://127.0.0.1:3002${p}${url.search}`, { method: req.method, headers: own, body: req.body, redirect: "manual" });
    return new Response(r.body, { status: r.status, headers: r.headers });
  }
  if (req.method === "GET" || req.method === "HEAD") { const w = await web(p); if (w) return w; }
  return new Response("no existe", { status: 404 });
}

/** Lee el cuerpo entero con tope, antes de que nadie lo toque. */
async function capped(req: Request): Promise<Request | null> {
  if (!req.body) return req;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of req.body) { if ((size += c.length) > MAX_BODY) return null; chunks.push(c); }
  return new Request(req.url, { method: req.method, headers: req.headers, body: await new Blob(chunks as BlobPart[]).arrayBuffer() });
}

Deno.serve({ port: Number(port), hostname: "0.0.0.0" }, async (req) => {
  const origin = req.headers.get("origin");
  const cors: Record<string, string> = origin && ORIGINS.includes(origin) ? {
    "access-control-allow-origin": origin, "access-control-allow-credentials": "true", vary: "origin",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, prefer, content-profile, accept-profile, x-upsert",
    "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS", "access-control-expose-headers": "content-range, set-auth-token",
  } : {};
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  let res: Response;
  try {
    const r = await capped(req);
    res = r ? await handle(r) : Response.json({ message: "archivo demasiado grande" }, { status: 413 });
  }
  catch (e: any) { console.error(e.message); res = Response.json({ message: e.message }, { status: e.code === "42501" ? 403 : e.code === "DUP" ? 409 : 400 }); }
  const headers = new Headers(res.headers);
  // PostgREST y las funciones traen sus propias cabeceras CORS (`*`): solo valen las de WEB_ORIGIN.
  for (const k of [...headers.keys()]) if (k.startsWith("access-control-")) headers.delete(k);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});
