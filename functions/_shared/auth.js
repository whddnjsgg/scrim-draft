const SESSION_COOKIE = "scrimlab_session";
const STATE_COOKIE = "scrimlab_oauth_state";
const SESSION_SECONDS = 8 * 60 * 60;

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
  const cookie = request.headers.get("Cookie") || "";
  const entry = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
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

async function signingKey(secret) {
  if (!secret || new TextEncoder().encode(secret).length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 bytes.");
  }
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function callbackLogin(request, env) {
  const requestUrl = new URL(request.url);
  const failure = (reason) => {
    const headers = new Headers({
      Location: new URL(`/?authError=${reason}`, request.url).toString(),
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearCookie(STATE_COOKIE));
    return new Response(null, { status: 302, headers });
  };
  if (requestUrl.searchParams.has("error")) return failure("access_denied");

  const code = requestUrl.searchParams.get("code");
  const expectedState = getCookie(request, STATE_COOKIE);
  const receivedState = requestUrl.searchParams.get("state") || "";
  if (!code || !expectedState || !receivedState || expectedState !== receivedState) return failure("failed");
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SESSION_SECRET || !env.GITHUB_ALLOWED_USERS) return failure("setup");

  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: new URL("/api/auth/callback", request.url).toString(),
        state: receivedState,
      }),
    });
    if (!tokenResponse.ok) throw new Error(`GitHub token exchange failed (${tokenResponse.status}).`);
    const tokenData = await tokenResponse.json();
    if (tokenData.error || !tokenData.access_token) return failure("failed");

    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${tokenData.access_token}`,
        "User-Agent": "ScrimLab",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!userResponse.ok) throw new Error(`GitHub user lookup failed (${userResponse.status}).`);
    const github = await userResponse.json();
    const allowedUsers = env.GITHUB_ALLOWED_USERS.split(",").map((user) => user.trim().toLowerCase()).filter(Boolean);
    if (!github.login || !allowedUsers.includes(github.login.toLowerCase())) return failure("not_allowed");

    const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
    const payload = {
      sub: github.login,
      name: github.name || github.login,
      avatar: typeof github.avatar_url === "string" ? github.avatar_url : "",
      exp: expiresAt,
    };
    const header = encodeBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const encodedPayload = encodeBase64Url(JSON.stringify(payload));
    const signingInput = `${header}.${encodedPayload}`;
    const signature = await crypto.subtle.sign("HMAC", await signingKey(env.SESSION_SECRET), new TextEncoder().encode(signingInput));
    const session = `${signingInput}.${encodeBase64Url(new Uint8Array(signature))}`;
    const headers = new Headers({ Location: new URL("/", request.url).toString(), "Cache-Control": "no-store" });
    headers.append("Set-Cookie", cookie(SESSION_COOKIE, session, SESSION_SECONDS));
    headers.append("Set-Cookie", clearCookie(STATE_COOKIE));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("GitHub OAuth callback failed.", error);
    return failure("failed");
  }
}

export async function readSession(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token || !env.SESSION_SECRET) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const signingInput = `${parts[0]}.${parts[1]}`;
    const verified = await crypto.subtle.verify(
      "HMAC",
      await signingKey(env.SESSION_SECRET),
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(signingInput),
    );
    if (!verified) return null;
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    if (header.alg !== "HS256" || typeof payload.sub !== "string" || !Number.isInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    const allowedUsers = (env.GITHUB_ALLOWED_USERS || "").split(",").map((user) => user.trim().toLowerCase()).filter(Boolean);
    if (!allowedUsers.includes(payload.sub.toLowerCase())) return null;
    return { login: payload.sub, name: typeof payload.name === "string" ? payload.name : payload.sub, avatar: typeof payload.avatar === "string" ? payload.avatar : "" };
  } catch (error) {
    console.error("Could not verify the GitHub session.", error);
    return null;
  }
}

export function generateOAuthState() {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function githubAuthorizationUrl(request, clientId, state) {
  const authorization = new URL("https://github.com/login/oauth/authorize");
  authorization.searchParams.set("client_id", clientId);
  authorization.searchParams.set("redirect_uri", new URL("/api/auth/callback", request.url).toString());
  authorization.searchParams.set("scope", "read:user");
  authorization.searchParams.set("state", state);
  return authorization.toString();
}

export function oauthStateCookie(state) {
  return cookie(STATE_COOKIE, state, 600);
}

export function clearSessionCookieHeaders() {
  return [clearCookie(SESSION_COOKIE), clearCookie(STATE_COOKIE)];
}
