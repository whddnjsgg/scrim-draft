import { jsonResponse, readSession } from "../../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  const user = await readSession(request, env);
  return jsonResponse({ user });
}
