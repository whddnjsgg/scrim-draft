import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { onRequestGet } from "../../../functions/api/download-replay.js";

const SESSION_SECRET = "test-session-secret-with-at-least-32-bytes";
const GRID_API_KEY = "test-grid-api-key";

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function sessionCookie() {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({
    email: "whddnjsgg@gmail.com",
    exp: Math.floor(Date.now() / 1000) + 60,
  }));
  const signingInput = `${header}.${payload}`;
  const key = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await webcrypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signingInput),
  );
  return `scrimlab_session=${signingInput}.${Buffer.from(signature).toString("base64url")}`;
}

test("replay endpoint authenticates, validates listed ready ROFL and streams with safe redirect", async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const requestUrl = new URL(String(input));
    const headers = new Headers(init.headers);
    calls.push({ url: requestUrl, headers, method: init.method, redirect: init.redirect });
    if (requestUrl.pathname.endsWith("/file-download/list/series-1")) {
      return new Response(JSON.stringify({
        files: [{
          id: "replay-riot-game-1",
          fileName: "replay_riot_series-1_1.rofl",
          status: "ready",
          fullURL: "http://api.grid.gg/file-download/replay-1",
        }],
      }), { headers: { "content-type": "application/json" } });
    }
    if (requestUrl.hostname === "api.grid.gg") {
      return new Response(null, { status: 302, headers: { location: "https://cdn.example/replay.rofl" } });
    }
    return new Response("replay bytes");
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const request = new Request(
    "https://scrim.example/api/download-replay?seriesId=series-1&fileId=replay-riot-game-1",
    { headers: { Cookie: await sessionCookie() } },
  );
  const response = await onRequestGet({
    request,
    env: { SESSION_SECRET, GRID_API_KEY: ` \n${GRID_API_KEY}\r\n `, GRID_BASE_URL: "https://api.grid.gg" },
  });

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition"), /replay_riot_series-1_1\.rofl/);
  assert.equal(await response.text(), "replay bytes");
  assert.equal(calls.length, 3);
  assert.equal(calls[0].headers.get("x-api-key"), GRID_API_KEY);
  assert.equal(calls[1].headers.get("x-api-key"), GRID_API_KEY);
  assert.equal(calls[1].url.protocol, "https:");
  assert.equal(calls[0].redirect, "manual");
  assert.equal(calls[1].redirect, "manual");
  assert.equal(calls[2].method, "GET");
  assert.equal(calls[2].redirect, "follow");
  assert.equal(Array.from(calls[2].headers).length, 0);
});

test("replay endpoint streams a direct GRID 200 response", async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const requestUrl = new URL(String(input));
    calls.push({ requestUrl, headers: new Headers(init.headers), redirect: init.redirect });
    if (requestUrl.pathname.endsWith("/file-download/list/series-1")) {
      return new Response(JSON.stringify({
        files: [{
          id: "replay-riot-game-1",
          fileName: "replay_riot_series-1_1.rofl",
          status: "ready",
          fullURL: "https://api.grid.gg/file-download/replay-1",
        }],
      }), { headers: { "content-type": "application/json" } });
    }
    return new Response("direct replay bytes");
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const request = new Request(
    "https://scrim.example/api/download-replay?seriesId=series-1&fileId=replay-riot-game-1",
    { headers: { Cookie: await sessionCookie() } },
  );
  const response = await onRequestGet({
    request,
    env: { SESSION_SECRET, GRID_API_KEY, GRID_BASE_URL: "https://api.grid.gg" },
  });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "direct replay bytes");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].headers.get("x-api-key"), GRID_API_KEY);
  assert.equal(calls[1].redirect, "manual");
});

test("replay endpoint preserves GRID auth only across GRID storage redirects", async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const requestUrl = new URL(String(input));
    calls.push({ requestUrl, headers: new Headers(init.headers), redirect: init.redirect });
    if (requestUrl.pathname.endsWith("/file-download/list/series-1")) {
      return new Response(JSON.stringify({
        files: [{
          id: "replay-riot-game-1",
          fileName: "replay_riot_series-1_1.rofl",
          status: "ready",
          fullURL: "https://api.grid.gg/file-download/replay-1",
        }],
      }), { headers: { "content-type": "application/json" } });
    }
    if (requestUrl.hostname === "api.grid.gg") {
      return new Response(null, {
        status: 302,
        headers: { location: "https://download.grid.gg/replay" },
      });
    }
    if (requestUrl.hostname === "download.grid.gg") {
      return new Response(null, {
        status: 302,
        headers: { location: "https://cdn.example/replay.rofl" },
      });
    }
    return new Response("replay bytes");
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const request = new Request(
    "https://scrim.example/api/download-replay?seriesId=series-1&fileId=replay-riot-game-1",
    { headers: { Cookie: await sessionCookie() } },
  );
  const response = await onRequestGet({
    request,
    env: { SESSION_SECRET, GRID_API_KEY, GRID_BASE_URL: "https://api.grid.gg" },
  });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "replay bytes");
  assert.equal(calls.length, 4);
  assert.equal(calls[1].headers.get("x-api-key"), GRID_API_KEY);
  assert.equal(calls[2].headers.get("x-api-key"), GRID_API_KEY);
  assert.equal(calls[2].redirect, "manual");
  assert.equal(calls[3].redirect, "follow");
  assert.equal(Array.from(calls[3].headers).length, 0);
});

test("replay endpoint returns upstream phase and status without exposing replay URLs", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const failures = [
    { phase: "listing", status: 503 },
    { phase: "download", downloadStep: "grid-download", status: 401 },
    { phase: "download", downloadStep: "storage-redirect", status: 403 },
  ];

  for (const failure of failures) {
    globalThis.fetch = async (input) => {
      const requestUrl = new URL(String(input));
      if (requestUrl.pathname.endsWith("/file-download/list/series-1")) {
        if (failure.phase === "listing") return new Response("unavailable", { status: failure.status });
        return new Response(JSON.stringify({
          files: [{
            id: "replay-riot-game-1",
            fileName: "replay_riot_series-1_1.rofl",
            status: "ready",
            fullURL: "https://api.grid.gg/file-download/private-signed-url",
          }],
        }), { headers: { "content-type": "application/json" } });
      }
      if (requestUrl.hostname === "api.grid.gg") {
        if (failure.downloadStep === "grid-download") {
          return new Response("Unauthorized", { status: failure.status });
        }
        return new Response(null, {
          status: 302,
          headers: { location: "https://cdn.example/private-signed-url" },
        });
      }
      return new Response(JSON.stringify({
        error: "AccessDenied",
        apiKey: GRID_API_KEY,
        authorization: "Bearer sensitive-token",
        source: "https://cdn.example/replay?signature=private-signature",
      }), { status: failure.status });
    };

    const request = new Request(
      "https://scrim.example/api/download-replay?seriesId=series-1&fileId=replay-riot-game-1",
      { headers: { Cookie: await sessionCookie() } },
    );
    const response = await onRequestGet({
      request,
      env: { SESSION_SECRET, GRID_API_KEY, GRID_BASE_URL: "https://api.grid.gg" },
    });
    const body = await response.json();

    assert.equal(response.status, 502);
    assert.equal(body.phase, failure.phase);
    assert.equal(body.status, failure.status);
    if (failure.downloadStep) assert.equal(body.downloadStep, failure.downloadStep);
    assert.doesNotMatch(JSON.stringify(body), /private-signed-url|test-grid-api-key/);
    if (failure.downloadStep === "storage-redirect") {
      assert.match(body.errorBody, /AccessDenied/);
      assert.doesNotMatch(body.errorBody, /test-grid-api-key|sensitive-token|cdn\.example|private-signature/);
    }
    if (failure.downloadStep === "grid-download") assert.equal(body.errorBody, "Unauthorized");
  }

});

test("replay endpoint exposes sanitized details when listing fails before an HTTP response", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => {
    throw new Error(`Invalid header value for ${GRID_API_KEY} at https://cdn.example/replay?signature=secret`);
  };

  const request = new Request(
    "https://scrim.example/api/download-replay?seriesId=series-1&fileId=replay-riot-game-1",
    { headers: { Cookie: await sessionCookie() } },
  );
  const response = await onRequestGet({
    request,
    env: { SESSION_SECRET, GRID_API_KEY: ` ${GRID_API_KEY}\n`, GRID_BASE_URL: "https://api.grid.gg" },
  });
  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.phase, "listing");
  assert.equal(body.status, null);
  assert.match(body.details, /Invalid header value/);
  assert.doesNotMatch(JSON.stringify(body), /test-grid-api-key|cdn\.example|signature=secret/);
});

test("replay endpoint rejects invalid identifiers before contacting GRID", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("GRID should not be called for invalid identifiers.");
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const request = new Request(
    "https://scrim.example/api/download-replay?seriesId=..%2Fprivate&fileId=file-1",
    { headers: { Cookie: await sessionCookie() } },
  );
  const response = await onRequestGet({
    request,
    env: { SESSION_SECRET, GRID_API_KEY, GRID_BASE_URL: "https://api.grid.gg" },
  });
  assert.equal(response.status, 400);
});

test("replay endpoint does not serve files that are not ready", async (t) => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({
      files: [{
        id: "replay-riot-game-1",
        fileName: "replay_riot_series-1_1.rofl",
        status: "pending",
        fullURL: "https://api.grid.gg/file-download/replay-1",
      }],
    }), { headers: { "content-type": "application/json" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const request = new Request(
    "https://scrim.example/api/download-replay?seriesId=series-1&fileId=replay-riot-game-1",
    { headers: { Cookie: await sessionCookie() } },
  );
  const response = await onRequestGet({
    request,
    env: { SESSION_SECRET, GRID_API_KEY, GRID_BASE_URL: "https://api.grid.gg" },
  });
  assert.equal(response.status, 404);
  assert.equal(fetchCount, 1);
});
