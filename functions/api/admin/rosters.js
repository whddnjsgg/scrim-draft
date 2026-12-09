import { jsonResponse, readSession, requireAdmin } from "../../_shared/auth.js";

const TEAM_ROSTERS_KEY = "team-rosters";
const MAX_BODY_BYTES = 20_000;
const MAX_TEAMS = 1_000;
const LANES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const LEAGUES = new Set(["LCK", "LCK CL"]);

function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

function teamKey(league, name) {
  const normalized = name.toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
  if (!normalized) throw new Error("Enter a valid team name.");
  return `${league}|${normalized}`;
}

async function readRosters(env) {
  const stored = await env.AUTH_USERS.get(TEAM_ROSTERS_KEY);
  if (!stored) return { version: 1, teams: {} };

  const parsed = JSON.parse(stored);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)
    || !parsed.teams || typeof parsed.teams !== "object" || Array.isArray(parsed.teams)) {
    throw new Error("The team-rosters data in AUTH_USERS is invalid.");
  }
  return { version: 1, teams: parsed.teams };
}

async function readRequestBody(request) {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_BODY_BYTES) return { error: "Request body is too large." };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { error: "Request body is too large." };
  try {
    return JSON.parse(text);
  } catch {
    return { error: "Request body must be valid JSON." };
  }
}

function normalizePlayers(body) {
  if (!body.players || typeof body.players !== "object" || Array.isArray(body.players)) {
    throw new Error("Player lists for each position are required.");
  }
  const players = {};
  for (const lane of LANES) {
    const names = body.players[lane];
    if (!Array.isArray(names) || names.length > 30
      || names.some((name) => typeof name !== "string" || name.trim().length > 80)) {
      throw new Error(`The ${lane} player list is invalid.`);
    }
    players[lane] = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  }
  return players;
}

export async function onRequest({ request, env }) {
  if (!env.AUTH_USERS) return jsonResponse({ error: "The AUTH_USERS KV namespace is not configured." }, 503);

  if (request.method === "GET") {
    const user = await readSession(request, env);
    if (!user) return jsonResponse({ error: "Authentication required." }, 401);
    try {
      return jsonResponse(await readRosters(env));
    } catch (error) {
      console.error("Could not read team rosters.", error);
      return jsonResponse({ error: "Could not load team rosters." }, 500);
    }
  }

  if (request.method !== "PUT") {
    return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET, PUT" });
  }
  const authorization = await requireAdmin(request, env);
  if (authorization.response) return authorization.response;
  if (!isSameOrigin(request)) return jsonResponse({ error: "Cross-origin changes are not allowed." }, 403);

  const body = await readRequestBody(request);
  if (body?.error) return jsonResponse({ error: body.error }, 400);
  const league = typeof body?.league === "string" ? body.league.trim() : "";
  const name = typeof body?.team === "string" ? body.team.trim() : "";
  if (!LEAGUES.has(league) || !name || name.length > 80) {
    return jsonResponse({ error: "Choose a valid league and team name." }, 400);
  }

  let players;
  let key;
  try {
    players = normalizePlayers(body);
    key = teamKey(league, name);
  } catch (error) {
    return jsonResponse({ error: error.message }, 400);
  }

  try {
    const rosters = await readRosters(env);
    if (!Object.prototype.hasOwnProperty.call(rosters.teams, key) && Object.keys(rosters.teams).length >= MAX_TEAMS) {
      return jsonResponse({ error: "The team roster limit has been reached." }, 400);
    }
    rosters.teams[key] = { team: name, ...players };
    await env.AUTH_USERS.put(TEAM_ROSTERS_KEY, JSON.stringify(rosters));
    return jsonResponse({ version: 1, key, roster: rosters.teams[key] });
  } catch (error) {
    console.error("Could not save team rosters.", error);
    return jsonResponse({ error: error.message || "Could not save team rosters." }, 500);
  }
}
