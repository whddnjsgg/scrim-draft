import assert from "node:assert/strict";
import test from "node:test";
import { onRequest } from "./rosters.js";

const SESSION_SECRET = "test-session-secret-with-at-least-32-bytes";

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function sessionCookie(email) {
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

function mockEnvironment() {
  const values = new Map();
  return {
    values,
    env: {
      SESSION_SECRET,
      AUTH_USERS: {
        get: async (key) => values.get(key) || null,
        put: async (key, value) => values.set(key, value),
      },
    },
  };
}

test("admin saves trimmed team player arrays and authorized users can read them", async () => {
  const { env, values } = mockEnvironment();
  const adminCookie = await sessionCookie("whddnjsgg@gmail.com");
  const payload = {
    league: "LCK",
    team: " Team Z ",
    players: {
      TOP: [" Player One ", "", "Player Two"],
      JUNGLE: [],
      MID: [],
      ADC: [" Bot Player "],
      SUPPORT: [],
    },
  };
  const saveResponse = await onRequest({
    request: new Request("https://scrim.example/api/admin/rosters", {
      method: "PUT",
      headers: {
        Cookie: `scrimlab_session=${adminCookie}`,
        Origin: "https://scrim.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }),
    env,
  });
  assert.equal(saveResponse.status, 200);
  const saved = await saveResponse.json();
  assert.equal(saved.key, "LCK|teamz");
  assert.deepEqual(saved.roster.TOP, ["Player One", "Player Two"]);
  assert.deepEqual(saved.roster.ADC, ["Bot Player"]);
  assert.equal(values.has("team-rosters"), true);

  const readerCookie = await sessionCookie("analyst@drx.gg");
  const readResponse = await onRequest({
    request: new Request("https://scrim.example/api/admin/rosters", {
      headers: { Cookie: `scrimlab_session=${readerCookie}` },
    }),
    env,
  });
  assert.equal(readResponse.status, 200);
  const document = await readResponse.json();
  assert.deepEqual(document.teams["LCK|teamz"].TOP, ["Player One", "Player Two"]);
});

test("non-admin users cannot update shared team rosters", async () => {
  const { env, values } = mockEnvironment();
  const cookie = await sessionCookie("analyst@drx.gg");
  const response = await onRequest({
    request: new Request("https://scrim.example/api/admin/rosters", {
      method: "PUT",
      headers: {
        Cookie: `scrimlab_session=${cookie}`,
        Origin: "https://scrim.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    }),
    env,
  });
  assert.equal(response.status, 403);
  assert.equal(values.has("team-rosters"), false);
});
