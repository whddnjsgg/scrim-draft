import { clearSessionCookieHeaders } from "../../_shared/auth.js";

export async function onRequestPost() {
  const headers = new Headers();
  clearSessionCookieHeaders().forEach((value) => headers.append("Set-Cookie", value));
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
