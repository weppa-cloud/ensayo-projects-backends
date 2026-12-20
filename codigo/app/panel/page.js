import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../../lib/auth.js";

export default async function Panel() {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) redirect("/");
  return <h1>Hola, {s.user.name}</h1>;
}
