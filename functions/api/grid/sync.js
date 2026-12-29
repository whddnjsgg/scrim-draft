import { jsonResponse, readSession } from "../../_shared/auth.js";

const WORKFLOW_URL = "https://api.github.com/repos/whddnjsgg/scrim-draft/actions/workflows/daily-grid-sync.yml";
const WORKFLOW_PATH = ".github/workflows/daily-grid-sync.yml";
const GITHUB_API_VERSION = "2022-11-28";
const MANUAL_SYNC_COOLDOWN_MS = 5 * 60 * 1000;

function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

async function authorizedUser(request, env) {
  try {
    const user = await readSession(request, env);
    return user ? { user } : { response: jsonResponse({ error: "Authentication required." }, 401) };
  } catch (error) {
    console.error("Could not verify GRID sync session.", error);
    return { response: jsonResponse({ error: "Could not verify the login session." }, 503) };
  }
}

function githubHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
  };
}

async function fetchWorkflowRuns(token) {
  const response = await fetch(`${WORKFLOW_URL}/runs?per_page=20`, {
    headers: githubHeaders(token),
  });
  if (!response.ok) {
    console.error("GRID sync workflow lookup failed.", response.status);
    throw new Error("Could not inspect GRID sync status.");
  }
  const payload = await response.json();
  if (!Array.isArray(payload.workflow_runs)) {
    throw new Error("GRID sync workflow status response was invalid.");
  }
  return payload.workflow_runs.filter((run) => run.path === WORKFLOW_PATH);
}

function runStatus(run) {
  return {
    status: run.status === "completed" ? "completed" : run.status,
    conclusion: run.conclusion || null,
    runId: run.id,
    event: run.event,
    createdAt: run.created_at,
    completedAt: run.updated_at,
  };
}

function isActive(run) {
  return ["queued", "in_progress", "waiting", "requested", "pending"].includes(run.status);
}

export async function onRequestPost({ request, env }) {
  const authorization = await authorizedUser(request, env);
  if (authorization.response) return authorization.response;
  if (!isSameOrigin(request)) return jsonResponse({ error: "Cross-origin changes are not allowed." }, 403);

  const token = String(env.GRID_SYNC_GITHUB_TOKEN || "").trim();
  if (!token) return jsonResponse({ error: "GRID sync is not configured." }, 503);

  try {
    const runs = await fetchWorkflowRuns(token);
    const activeRun = runs.find(isActive);
    if (activeRun) return jsonResponse({ ...runStatus(activeRun), status: "in_progress" }, 409);
    const latestManualRun = runs.find((run) => run.event === "workflow_dispatch");
    if (latestManualRun && Date.now() - Date.parse(latestManualRun.created_at) < MANUAL_SYNC_COOLDOWN_MS) {
      return jsonResponse(runStatus(latestManualRun), 409);
    }

    const requestId = crypto.randomUUID().replace(/-/g, "");
    const response = await fetch(`${WORKFLOW_URL}/dispatches`, {
      method: "POST",
      headers: { ...githubHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        ref: "main",
        inputs: { request_id: requestId },
      }),
    });
    if (!response.ok) {
      console.error("GRID sync workflow dispatch failed.", response.status);
      return jsonResponse({ error: "Could not start GRID sync." }, 502);
    }
    return jsonResponse({ status: "queued", requestId }, 202);
  } catch (error) {
    console.error("Could not start GRID sync.", error);
    return jsonResponse({ error: "Could not start GRID sync." }, 502);
  }
}

export async function onRequestGet({ request, env }) {
  const authorization = await authorizedUser(request, env);
  if (authorization.response) return authorization.response;

  const token = String(env.GRID_SYNC_GITHUB_TOKEN || "").trim();
  if (!token) return jsonResponse({ error: "GRID sync is not configured." }, 503);

  const url = new URL(request.url);
  const requestId = url.searchParams.get("requestId") || "";
  const runId = url.searchParams.get("runId") || "";
  const latest = url.searchParams.get("latest") === "1";
  if (requestId && !/^[a-f0-9]{32}$/.test(requestId)) {
    return jsonResponse({ error: "Invalid GRID sync request ID." }, 400);
  }
  if (runId && !/^\d+$/.test(runId)) return jsonResponse({ error: "Invalid GRID sync run ID." }, 400);
  if (Number(Boolean(requestId)) + Number(Boolean(runId)) + Number(latest) !== 1) {
    return jsonResponse({ error: "Choose one GRID sync status query." }, 400);
  }

  try {
    if (runId) {
      const response = await fetch(`${WORKFLOW_URL}/runs/${runId}`, {
        headers: githubHeaders(token),
      });
      if (response.status === 404) return jsonResponse({ error: "GRID sync run was not found." }, 404);
      if (!response.ok) throw new Error(`Could not read GRID sync run (${response.status}).`);
      const run = await response.json();
      if (run.path !== WORKFLOW_PATH) return jsonResponse({ error: "GRID sync run was not found." }, 404);
      return jsonResponse(runStatus(run));
    }

    const runs = await fetchWorkflowRuns(token);
    const run = latest
      ? runs.find((candidate) => candidate.event === "schedule")
      : runs.find((candidate) => candidate.display_title?.includes(requestId));
    if (!run) return jsonResponse({ status: "queued", requestId });
    return jsonResponse(runStatus(run));
  } catch (error) {
    console.error("Could not read GRID sync status.", error);
    return jsonResponse({ error: "Could not read GRID sync status." }, 502);
  }
}
