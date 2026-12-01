import { generateOAuthState, googleAuthorizationUrl, oauthStateCookie } from "../../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.SESSION_SECRET) {
    return new Response("Google sign-in is not configured.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  if (new TextEncoder().encode(env.SESSION_SECRET).length < 32) {
    return new Response("SESSION_SECRET must contain at least 32 bytes.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const state = generateOAuthState();
  const headers = new Headers({
    Location: googleAuthorizationUrl(request, env.GOOGLE_OAUTH_CLIENT_ID, state),
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", oauthStateCookie(state));
  return new Response(null, { status: 302, headers });
}
