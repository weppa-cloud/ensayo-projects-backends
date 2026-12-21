"use client";
import { useEffect, useState } from "react";

const post = (url, body, method = "POST") =>
  fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export default function Home() {
  const [user, setUser] = useState(undefined);
  const [tasks, setTasks] = useState([]);
  const [msg, setMsg] = useState("");

  async function load() {
    const s = await (await fetch("/api/auth/get-session")).json().catch(() => null);
    setUser(s?.user ?? null);
    if (s?.user) setTasks(await (await fetch("/api/tasks")).json());
  }
  useEffect(() => { load(); }, []);

  async function enter(e, signUp) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await fetch(signUp ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", "x-signup-token": String(f.get("token") || "") },
      body: JSON.stringify({ email: f.get("email"), password: f.get("password"), name: f.get("email") }),
    });
    setMsg(r.ok ? "" : (await r.json().catch(() => ({}))).message || "No se pudo");
    if (r.ok) load();
  }
  async function add(e) {
    e.preventDefault();
    const f = e.currentTarget;
    await post("/api/tasks", { title: new FormData(f).get("title") });
    f.reset(); load();
  }
  async function invite(e) {
    e.preventDefault();
    const f = e.currentTarget;
    const r = await post("/api/invitations", { email: new FormData(f).get("email") });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? `Token de ${j.invitado} (se muestra una vez, vale 7 días): ${j.token}` : j.error || "Solo el dueño invita");
    f.reset();
  }

  if (user === undefined) return <p>Cargando…</p>;
  if (!user)
    return (
      <main>
        <h1>Tareas</h1>
        <form onSubmit={(e) => enter(e, false)}>
          <input name="email" type="email" placeholder="Correo" required />
          <input name="password" type="password" placeholder="Contraseña (8 o más)" required />
          <input name="token" type="password" placeholder="Token de invitación (el dueño: su token de arranque)" />
          <button>Entrar</button>
          <button type="button" onClick={(e) => enter({ preventDefault() {}, currentTarget: e.currentTarget.form }, true)}>Registrarme</button>
        </form>
        <p>{msg}</p>
      </main>
    );
  return (
    <main>
      <h1>Tareas de {user.email}</h1>
      <form onSubmit={add}><input name="title" placeholder="Nueva tarea" required /><button>Agregar</button></form>
      <ul>
        {tasks.map((t) => (
          <li key={t.id}>
            <input type="checkbox" checked={t.done} onChange={async () => { await post(`/api/tasks/${t.id}`, { done: !t.done }, "PATCH"); load(); }} />
            {t.title}
            <button onClick={async () => { await fetch(`/api/tasks/${t.id}`, { method: "DELETE" }); load(); }}>Borrar</button>
          </li>
        ))}
      </ul>
      <form onSubmit={invite}><input name="email" type="email" placeholder="Invitar a este correo" required /><button>Invitar</button></form>
      <button onClick={async () => { await post("/api/auth/sign-out", {}); load(); }}>Salir</button>
      <p>{msg}</p>
    </main>
  );
}
