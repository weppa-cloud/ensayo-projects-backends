// Función tal como la escribe Lovable.
Deno.serve(async (req) => {
  const { nombre } = await req.json();
  return new Response(JSON.stringify({ saludo: `Hola ${nombre}`, usuario: req.headers.get("x-user-id") }), { headers: { "content-type": "application/json" } });
});
