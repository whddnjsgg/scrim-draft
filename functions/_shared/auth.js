const SESSION_COOKIE = "scrimlab_session";
const STATE_COOKIE = "scrimlab_oauth_state";
const SESSION_SECONDS = 365 * 24 * 60 * 60;
const SESSION_REFRESH_THRESHOLD = SESSION_SECONDS / 2;
const USER_LIST_KEY = "allowed-users";
const LCK_CL_USERS_KEY = "lck-cl-users";
export const ADMIN_EMAIL = "whddnjsgg@gmail.com";
const ALLOWED_DOMAINS = ["@drx.gg"];

function encodeBase64Url(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const entry = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? entry.slice(name.length + 1) : "";
}

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function clearCookie(name) {
  return cookie(name, "", 0);
}

export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export async function readAllowedEmails(env) {
  if (!env.AUTH_USERS) throw new Error("AUTH_USERS KV namespace is not configured.");
  const value = await env.AUTH_USERS.get(USER_LIST_KEY);
  if (!value) return [];
  const emails = JSON.parse(value);
  if (!Array.isArray(emails) || emails.some((email) => typeof email !== "string")) {
    throw new Error("The allowed-user list in AUTH_USERS is invalid.");
  }
  return [...new Set(emails.map(normalizeEmail).filter(Boolean))];
}

export async function readLckClEmails(env) {
  if (!env.AUTH_USERS) throw new Error("AUTH_USERS KV namespace is not configured.");
  const value = await env.AUTH_USERS.get(LCK_CL_USERS_KEY);
  if (!value) return [];
  const emails = JSON.parse(value);
  if (!Array.isArray(emails) || emails.some((email) => typeof email !== "string")) {
    throw new Error("The LCK CL user list in AUTH_USERS is invalid.");
  }
  return [...new Set(emails.map(normalizeEmail).filter(Boolean))];
}

export async function isAuthorizedEmail(email, env) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  if (normalized === ADMIN_EMAIL) return true;
  if (ALLOWED_DOMAINS.some((domain) => normalized.endsWith(domain))) return true;
  if (!env.AUTH_USERS) throw new Error("AUTH_USERS KV namespace is not configured.");
  return (await readAllowedEmails(env)).includes(normalized);
}

async function signingKey(secret) {
  if (!secret || new TextEncoder().encode(secret).length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 bytes.");
  }
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function createSession(email, name, avatar, env) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = { sub: email, email, name, avatar, exp: expiresAt };
  const header = encodeBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const signingInput = `${header}.${encodedPayload}`;
  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(env.SESSION_SECRET),
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function callbackLogin(request, env) {
  const requestUrl = new URL(request.url);
  const failure = (reason) => {
    const messages = {
      access_denied: "Google 로그인을 취소했습니다.",
      failed: "Google 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      not_allowed: "이 Google 계정은 관리자가 허용하지 않았습니다.",
      setup: "Google 로그인이 아직 설정되지 않았습니다. 사이트 관리자에게 문의해 주세요.",
    };
    const message = messages[reason] || messages.failed;
    const headers = new Headers({
      "Cache-Control": "no-store",
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    });
    headers.append("Set-Cookie", clearCookie(STATE_COOKIE));
    headers.append("Set-Cookie", clearCookie(SESSION_COOKIE));
    return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>로그인 실패</title><body style="font:16px sans-serif;max-width:38rem;margin:10vh auto;padding:1rem;background:#10120f;color:#eee"><h1>로그인할 수 없습니다</h1><p>${message}</p><a style="color:#c9ef6a" href="/api/auth/login">다시 로그인</a></body></html>`, {
      status: reason === "setup" ? 503 : 403,
      headers,
    });
  };
  if (requestUrl.searchParams.has("error")) return failure("access_denied");

  const code = requestUrl.searchParams.get("code");
  const expectedState = getCookie(request, STATE_COOKIE);
  const receivedState = requestUrl.searchParams.get("state") || "";
  if (!code || !expectedState || !receivedState || expectedState !== receivedState) return failure("failed");
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.SESSION_SECRET) return failure("setup");

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_OAUTH_CLIENT_ID,
        client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
        redirect_uri: new URL("/api/auth/callback", request.url).toString(),
        grant_type: "authorization_code",
      }),
    });
    if (!tokenResponse.ok) throw new Error(`Google token exchange failed (${tokenResponse.status}).`);
    const tokenData = await tokenResponse.json();
    if (!tokenData.access_token) return failure("failed");

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileResponse.ok) throw new Error(`Google user lookup failed (${profileResponse.status}).`);
    const profile = await profileResponse.json();
    const email = normalizeEmail(profile.email);
    if (!profile.sub || !email || profile.email_verified !== true) return failure("failed");
    if (!(await isAuthorizedEmail(email, env))) return failure("not_allowed");

    const session = await createSession(
      email,
      typeof profile.name === "string" && profile.name ? profile.name : email,
      typeof profile.picture === "string" ? profile.picture : "",
      env,
    );
    const headers = new Headers({ Location: new URL("/", request.url).toString(), "Cache-Control": "no-store" });
    headers.append("Set-Cookie", cookie(SESSION_COOKIE, session, SESSION_SECONDS));
    headers.append("Set-Cookie", clearCookie(STATE_COOKIE));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("Google OAuth callback failed.", error);
    return failure("failed");
  }
}

export async function readSession(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  if (!env.SESSION_SECRET) throw new Error("SESSION_SECRET is not configured.");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header;
  let payload;
  let signature;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    signature = decodeBase64Url(parts[2]);
  } catch {
    return null;
  }
  if (!header || typeof header !== "object" || Array.isArray(header)
    || !payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const email = normalizeEmail(payload.email || payload.sub);
  if (header.alg !== "HS256" || !email || !Number.isInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
  const signingInput = `${parts[0]}.${parts[1]}`;
  const verified = await crypto.subtle.verify(
    "HMAC",
    await signingKey(env.SESSION_SECRET),
    signature,
    new TextEncoder().encode(signingInput),
  );
  if (!verified || !(await isAuthorizedEmail(email, env))) return null;
  return {
    email,
    name: typeof payload.name === "string" ? payload.name : email,
    avatar: typeof payload.avatar === "string" ? payload.avatar : "",
    isAdmin: email === ADMIN_EMAIL,
    sessionExpiresAt: payload.exp,
  };
}

export async function refreshSessionCookie(user, env) {
  const now = Math.floor(Date.now() / 1000);
  if (user.sessionExpiresAt - now > SESSION_REFRESH_THRESHOLD) return null;
  const session = await createSession(user.email, user.name, user.avatar, env);
  return cookie(SESSION_COOKIE, session, SESSION_SECONDS);
}

export async function requireAdmin(request, env) {
  const user = await readSession(request, env);
  if (!user) return { response: jsonResponse({ error: "Authentication required." }, 401) };
  if (!user.isAdmin) return { response: jsonResponse({ error: "Administrator access required." }, 403) };
  return { user };
}

export function generateOAuthState() {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function googleAuthorizationUrl(request, clientId, state) {
  const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorization.searchParams.set("client_id", clientId);
  authorization.searchParams.set("redirect_uri", new URL("/api/auth/callback", request.url).toString());
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("scope", "openid email profile");
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("prompt", "select_account");
  return authorization.toString();
}

export function oauthStateCookie(state) {
  return cookie(STATE_COOKIE, state, 600);
}

export function clearSessionCookieHeaders() {
  return [clearCookie(SESSION_COOKIE), clearCookie(STATE_COOKIE)];
}