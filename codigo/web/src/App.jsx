// App de ejemplo tipo Lovable: supabase-js contra el backend propio, en el mismo origen.
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const KEY = "token";
// supabase-js suma /rest/v1, /storage/v1 y /functions/v1 al origen; la sesión es el token de Better Auth.
const sb = createClient(location.origin, "public", { accessToken: async () => localStorage.getItem(KEY) });

async function auth(path, body) {
  const r = await fetch(`/api/auth/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `Error ${r.status}`);
  return { token: r.headers.get("set-auth-token") };
}

export default function App() {
  const [user, setUser] = useState(null);
  const [listo, setListo] = useState(false);
  useEffect(() => {
    const token = localStorage.getItem(KEY);
    if (!token) return setListo(true);
    fetch("/api/auth/get-session", { headers: { authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then((s) => setUser(s?.user ?? null)).catch(() => {}).finally(() => setListo(true));
  }, []);
  if (!listo) return <p>Cargando…</p>;
  return (
    <main>
      <h1>Mis tareas</h1>
      {user ? <Panel user={user} salir={() => { localStorage.removeItem(KEY); setUser(null); }} /> : <Entrar onUser={setUser} />}
    </main>
  );
}

function Entrar({ onUser }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function entrar(registrar) {
    setError("");
    try {
      if (registrar) await auth("sign-up/email", { email, password, name: email.split("@")[0] });
      const { token } = await auth("sign-in/email", { email, password });
      localStorage.setItem(KEY, token);
      const s = await (await fetch("/api/auth/get-session", { headers: { authorization: `Bearer ${token}` } })).json();
      onUser(s.user);
    } catch (e) { setError(e.message); }
  }
  return (
    <section>
      <form onSubmit={(e) => { e.preventDefault(); entrar(false); }}>
        <label>Correo <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Contraseña <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></label>
        <button type="submit">Entrar</button>
        <button type="button" onClick={() => entrar(true)}>Registrarme</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Panel({ user, salir }) {
  const [todos, setTodos] = useState([]);
  const [archivos, setArchivos] = useState([]);
  const [titulo, setTitulo] = useState("");
  const [editando, setEditando] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const fallo = (e) => { setAviso(""); setError(e?.message || String(e)); };

  const cargar = useCallback(async () => {
    const t = await sb.from("todos").select("id,title").order("title");
    if (t.error) return fallo(t.error);
    setTodos(t.data);
    const f = await sb.storage.from("docs").list(user.id);
    if (f.error) return fallo(f.error);
    setArchivos(f.data);
  }, [user.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const run = async (p, ok) => { setError(""); const r = await p; if (r.error) return fallo(r.error); await cargar(); setAviso(ok ?? ""); };

  return (
    <section>
      <p>Sesión: <strong data-testid="usuario">{user.email}</strong> <button onClick={salir}>Salir</button></p>
      {error && <p role="alert">{error}</p>}
      {aviso && <p className="ok" role="status">{aviso}</p>}

      <h2>Tareas</h2>
      <form onSubmit={(e) => { e.preventDefault(); if (titulo.trim()) run(sb.from("todos").insert({ title: titulo.trim() }), "Tarea creada").then(() => setTitulo("")); }}>
        <input type="text" aria-label="Nueva tarea" placeholder="Nueva tarea" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        <button type="submit">Agregar</button>
      </form>
      <ul data-testid="tareas">
        {todos.map((t) => (
          <li key={t.id}>
            {editando?.id === t.id ? (
              <>
                <input type="text" aria-label="Editar tarea" value={editando.title} onChange={(e) => setEditando({ id: t.id, title: e.target.value })} />
                <button onClick={() => run(sb.from("todos").update({ title: editando.title }).eq("id", t.id), "Tarea guardada").then(() => setEditando(null))}>Guardar</button>
                <button onClick={() => setEditando(null)}>Cancelar</button>
              </>
            ) : (
              <>
                <span>{t.title}</span>
                <button onClick={() => setEditando({ id: t.id, title: t.title })}>Editar</button>
                <button onClick={() => run(sb.from("todos").delete().eq("id", t.id), "Tarea borrada")}>Borrar</button>
              </>
            )}
          </li>
        ))}
      </ul>
      {todos.length === 0 && <p>Aún no tienes tareas.</p>}

      <h2>Archivos</h2>
      <form onSubmit={(e) => {
        e.preventDefault();
        const f = e.currentTarget.elements.archivo.files[0];
        if (!f) return fallo(new Error("Elige un archivo"));
        run(sb.storage.from("docs").upload(`${user.id}/${f.name}`, f), `Archivo ${f.name} subido`);
      }}>
        <input type="file" name="archivo" aria-label="Archivo" />
        <button type="submit">Subir</button>
      </form>
      <ul data-testid="archivos">
        {archivos.map((a) => (
          <li key={a.name}>
            <span>{a.name}</span>
            <button onClick={async () => {
              const r = await sb.storage.from("docs").download(`${user.id}/${a.name}`);
              if (r.error) return fallo(r.error);
              const url = URL.createObjectURL(r.data), l = document.createElement("a");
              l.href = url; l.download = a.name; l.click(); URL.revokeObjectURL(url);
              setAviso(`Archivo ${a.name} descargado`);
            }}>Descargar</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
