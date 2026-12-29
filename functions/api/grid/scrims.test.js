import assert from "node:assert/strict";
import test from "node:test";
import { onRequestGet } from "./scrims.js";

const SESSION_SECRET = "test-session-secret-with-at-least-32-bytes";

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function sessionCookie(email = "analyst@drx.gg") {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({
    email,
    exp: Math.floor(Date.now() / 1000) + 3600,
  }));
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

function request(cookie = "") {
  return new Request("https://scrim.example/api/grid/scrims", {
    headers: cookie ? { Cookie: `scrimlab_session=${cookie}` } : {},
  });
}

test("private SCRIM archive requires an authenticated session", async () => {
  const response = await onRequestGet({
    request: request(),
    env: { SESSION_SECRET },
  });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("private SCRIM archive returns only the authenticated KV payload", async () => {
  const cookie = await sessionCookie();
  let keyRead;
  const archive = {
    version: 1,
    updatedAt: "2026-12-29T13:00:00.000Z",
    matches: [{ id: "series-1-1", seriesType: "SCRIM" }],
  };
  const response = await onRequestGet({
    request: request(cookie),
    env: {
      SESSION_SECRET,
      SCRIM_ARCHIVE: {
        get: async (key, options) => {
          keyRead = { key, options };
          return archive;
        },
      },
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(keyRead, { key: "scrim-matches", options: { type: "json" } });
  assert.deepEqual(await response.json(), archive);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("private SCRIM archive reports an absent KV binding", async () => {
  const cookie = await sessionCookie();
  const response = await onRequestGet({
    request: request(cookie),
    env: { SESSION_SECRET },
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/);
});
