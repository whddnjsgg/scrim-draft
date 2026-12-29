import assert from "node:assert/strict";
import test from "node:test";
import { onRequestGet, onRequestPost } from "./sync.js";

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

function mockEnv(token = "github-test-token") {
  return {
    SESSION_SECRET,
    GRID_SYNC_GITHUB_TOKEN: token,
    GRID_API_KEY: "grid-api-key-must-not-be-returned",
  };
}

function request(url, cookie, init = {}) {
  return new Request(url, {
    ...init,
    headers: {
      Cookie: `scrimlab_session=${cookie}`,
      ...(init.headers || {}),
    },
  });
}

test("GRID sync dispatch requires an authenticated same-origin request", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("GitHub should not be called.");
  };
  const cookie = await sessionCookie();
  try {
    const unauthenticated = await onRequestPost({
      request: new Request("https://scrim.example/api/grid/sync", { method: "POST" }),
      env: mockEnv(),
    });
    const crossOrigin = await onRequestPost({
      request: request("https://scrim.example/api/grid/sync", cookie, {
        method: "POST",
        headers: { Origin: "https://attacker.example" },
      }),
      env: mockEnv(),
    });
    assert.equal(unauthenticated.status, 401);
    assert.equal(crossOrigin.status, 403);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GRID sync dispatch uses a server token and returns only a request ID", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/runs?per_page=20")) {
      return new Response(JSON.stringify({ workflow_runs: [] }), {
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(null, { status: 204 });
  };
  const cookie = await sessionCookie();
  try {
    const response = await onRequestPost({
      request: request("https://scrim.example/api/grid/sync", cookie, {
        method: "POST",
        headers: { Origin: "https://scrim.example" },
      }),
      env: mockEnv(),
    });
    const payload = await response.json();
    assert.equal(response.status, 202);
    assert.equal(payload.status, "queued");
    assert.match(payload.requestId, /^[a-f0-9]{32}$/);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].init.headers.Authorization, "Bearer github-test-token");
    assert.deepEqual(JSON.parse(calls[1].init.body), {
      ref: "main",
      inputs: { request_id: payload.requestId },
    });
    assert.equal(JSON.stringify(payload).includes("grid-api-key-must-not-be-returned"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GRID sync returns the existing active workflow instead of dispatching another", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({
      workflow_runs: [{
        id: 123,
        path: ".github/workflows/daily-grid-sync.yml",
        status: "in_progress",
        created_at: "2026-12-29T13:00:00Z",
        updated_at: "2026-12-29T13:01:00Z",
      }],
    }), { headers: { "content-type": "application/json" } });
  };
  const cookie = await sessionCookie();
  try {
    const response = await onRequestPost({
      request: request("https://scrim.example/api/grid/sync", cookie, {
        method: "POST",
        headers: { Origin: "https://scrim.example" },
      }),
      env: mockEnv(),
    });
    const payload = await response.json();
    assert.equal(response.status, 409);
    assert.equal(payload.status, "in_progress");
    assert.equal(payload.runId, 123);
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GRID sync cooldown reuses a recent completed manual workflow", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({
      workflow_runs: [{
        id: 789,
        path: ".github/workflows/daily-grid-sync.yml",
        event: "workflow_dispatch",
        status: "completed",
        conclusion: "success",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }],
    }), { headers: { "content-type": "application/json" } });
  };
  const cookie = await sessionCookie();
  try {
    const response = await onRequestPost({
      request: request("https://scrim.example/api/grid/sync", cookie, {
        method: "POST",
        headers: { Origin: "https://scrim.example" },
      }),
      env: mockEnv(),
    });
    const payload = await response.json();
    assert.equal(response.status, 409);
    assert.equal(payload.status, "completed");
    assert.equal(payload.runId, 789);
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GRID sync status returns only the matching workflow's public status", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: 456,
    path: ".github/workflows/daily-grid-sync.yml",
    status: "completed",
    conclusion: "success",
    created_at: "2026-12-29T13:00:00Z",
    updated_at: "2026-12-29T13:02:00Z",
  }), { headers: { "content-type": "application/json" } });
  const cookie = await sessionCookie();
  try {
    const response = await onRequestGet({
      request: request("https://scrim.example/api/grid/sync?runId=456", cookie),
      env: mockEnv(),
    });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.status, "completed");
    assert.equal(payload.conclusion, "success");
    assert.equal(JSON.stringify(payload).includes("grid-api-key-must-not-be-returned"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("scheduled status lookup ignores newer manual runs", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    workflow_runs: [
      {
        id: 900,
        path: ".github/workflows/daily-grid-sync.yml",
        event: "workflow_dispatch",
        status: "completed",
        conclusion: "success",
        created_at: "2026-12-29T14:00:00Z",
        updated_at: "2026-12-29T14:01:00Z",
      },
      {
        id: 899,
        path: ".github/workflows/daily-grid-sync.yml",
        event: "schedule",
        status: "completed",
        conclusion: "success",
        created_at: "2026-12-29T13:00:00Z",
        updated_at: "2026-12-29T13:02:00Z",
      },
    ],
  }), { headers: { "content-type": "application/json" } });
  const cookie = await sessionCookie();
  try {
    const response = await onRequestGet({
      request: request("https://scrim.example/api/grid/sync?latest=1", cookie),
      env: mockEnv(),
    });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.runId, 899);
    assert.equal(payload.event, "schedule");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
