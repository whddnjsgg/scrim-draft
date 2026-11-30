import { readSession } from "./_shared/auth.js";

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/auth/") || (url.pathname === "/" && url.searchParams.has("authError"))) return next();

  const user = await readSession(request, env);
  if (user) return next();

  return Response.redirect(new URL("/api/auth/login", request.url), 302);
}
