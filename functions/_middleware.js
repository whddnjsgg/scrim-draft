import { readSession, refreshSessionCookie } from "./_shared/auth.js";

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/auth/")) return next();

  let user;
  try {
    user = await readSession(request, env);
  } catch (error) {
    console.error("Could not verify the request session.", error);
    return new Response("Authentication is temporarily unavailable. Please try again.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (user) {
    const response = await next();
    try {
      const refreshedCookie = await refreshSessionCookie(user, env);
      if (!refreshedCookie) return response;
      const headers = new Headers(response.headers);
      headers.append("Set-Cookie", refreshedCookie);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (error) {
      console.error("Could not refresh the request session.", error);
      return new Response("Authentication is temporarily unavailable. Please try again.", {
        status: 503,
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
      });
    }
  }

  return Response.redirect(new URL("/api/auth/login", request.url), 302);
}
