import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createAuthClient } from "better-auth/react";
const auth = createAuthClient();

function App() {
  const { data } = auth.useSession();
  const submit = (fn) => async (e) => { e.preventDefault(); const f = new FormData(e.target); await fn(f); e.target.reset(); };
  if (!data) return (
    <form onSubmit={submit(async (f) => {
      const body = { email: f.get("email"), password: f.get("password") };
      const r = await auth.signIn.email(body);
      if (r.error) await auth.signUp.email({ ...body, name: body.email });
    })}>
      <input name="email" type="email" placeholder="Correo" />
      <input name="password" type="password" placeholder="Clave" />
      <button>Entrar</button>
    </form>
  );
  return <Files user={data.user} />;
}

function Files({ user }) {
  const [files, setFiles] = useState([]);
  const [msg, setMsg] = useState("");
  const load = async () => {
    const r = await fetch("/api/uploads");
    if (r.ok) setFiles(await r.json());
  };
  useEffect(() => { load(); }, []);
  const upload = async (e) => {
    e.preventDefault();
    const form = e.target;
    const r = await fetch("/api/uploads", { method: "POST", body: new FormData(form) });
    setMsg(r.ok ? "" : r.status === 413 ? "Archivo demasiado grande o cupo lleno" : "No se pudo subir");
    if (r.ok) form.reset();
    load();
  };
  const remove = async (id) => {
    await fetch(`/api/uploads/${id}`, { method: "DELETE" });
    load();
  };
  return (
    <main>
      <p>{user.email} <button onClick={() => auth.signOut()}>Salir</button></p>
      <form onSubmit={upload}>
        <input name="file" type="file" required /><button>Subir</button>
      </form>
      {msg && <p role="alert">{msg}</p>}
      <ul aria-label="Archivos">
        {files.map((f) => (
          <li key={f.id}>
            {f.name} ({f.size} bytes){" "}
            <a href={`/api/uploads/${f.id}`} download>Descargar</a>{" "}
            <button onClick={() => remove(f.id)}>Borrar</button>
          </li>
        ))}
        {files.length === 0 && <li>Sin archivos</li>}
      </ul>
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
