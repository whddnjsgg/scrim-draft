import assert from "node:assert/strict";
import test from "node:test";
import { callbackLogin } from "./auth.js";
import { onRequest as authMiddleware } from "../_middleware.js";
import { onRequestGet as getAuthSession } from "../api/auth/me.js";

const SESSION_SECRET = "test-session-secret-with-at-least-32-bytes";
const YEAR_IN_SECONDS = 365 * 24 * 60 * 60;

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function signedSession(email, expiresAt) {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({ sub: email, email, name: "Test User", avatar: "", exp: expiresAt }));
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${Buffer.from(signature).toString("base64url")}`;
}

function cookieToken(setCookie, name) {
  const cookie = setCookie.split(";")[0];
  assert.ok(cookie.startsWith(`${name}=`));
  return decodeURIComponent(cookie.slice(name.length + 1));
}

test("Google login issues a persistent one-year app session cookie", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url) === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "google-access-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({
      sub: "google-user-id",
      email: "analyst@drx.gg",
      email_verified: true,
      name: "Analyst",
    }), { status: 200 });
  };
  try {
    const response = await callbackLogin(new Request(
      "https://scrim.example/api/auth/callback?code=code&state=state",
      { headers: { Cookie: "scrimlab_oauth_state=state" } },
    ), {
      SESSION_SECRET,
      GOOGLE_OAUTH_CLIENT_ID: "client-id",
      GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
    });

    assert.equal(response.status, 302);
    const sessionCookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith("scrimlab_session="));
    assert.ok(sessionCookie.includes(`Max-Age=${YEAR_IN_SECONDS}`));
    const [, payload] = cookieToken(sessionCookie, "scrimlab_session").split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    assert.ok(claims.exp >= Math.floor(Date.now() / 1000) + YEAR_IN_SECONDS - 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authenticated requests refresh the persistent session before it expires", async () => {
  const token = await signedSession("analyst@drx.gg", Math.floor(Date.now() / 1000) + 60);
  const response = await authMiddleware({
    request: new Request("https://scrim.example/", { headers: { Cookie: `scrimlab_session=${token}` } }),
    env: { SESSION_SECRET },
    next: async () => new Response("ok"),
  });

  assert.equal(await response.text(), "ok");
  const refreshedCookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith("scrimlab_session="));
  assert.ok(refreshedCookie.includes(`Max-Age=${YEAR_IN_SECONDS}`));
  const [, payload] = cookieToken(refreshedCookie, "scrimlab_session").split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  assert.ok(claims.exp >= Math.floor(Date.now() / 1000) + YEAR_IN_SECONDS - 2);
});

test("temporary authorization storage failures do not redirect users to login", async () => {
  const token = await signedSession("analyst@example.com", Math.floor(Date.now() / 1000) + 3600);
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = await authMiddleware({
      request: new Request("https://scrim.example/", { headers: { Cookie: `scrimlab_session=${token}` } }),
      env: {
        SESSION_SECRET,
        AUTH_USERS: { get: async () => { throw new Error("KV unavailable"); } },
      },
      next: async () => new Response("ok"),
    });

    assert.equal(response.status, 503);
    assert.equal(response.headers.has("Location"), false);
  } finally {
    console.error = originalConsoleError;
  }
});

test("temporary authorization storage failures do not report a logged-out session", async () => {
  const token = await signedSession("analyst@example.com", Math.floor(Date.now() / 1000) + 3600);
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = await getAuthSession({
      request: new Request("https://scrim.example/api/auth/me", {
        headers: { Cookie: `scrimlab_session=${token}` },
      }),
      env: {
        SESSION_SECRET,
        AUTH_USERS: { get: async () => { throw new Error("KV unavailable"); } },
      },
    });

    assert.equal(response.status, 503);
    assert.notDeepEqual(await response.json(), { user: null });
  } finally {
    console.error = originalConsoleError;
  }
});

test("malformed session cookies are treated as unauthenticated", async () => {
  const response = await authMiddleware({
    request: new Request("https://scrim.example/", {
      headers: { Cookie: "scrimlab_session=bnVsbA.bnVsbA." },
    }),
    env: { SESSION_SECRET },
    next: async () => new Response("ok"),
  });

  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), "https://scrim.example/api/auth/login");
});
