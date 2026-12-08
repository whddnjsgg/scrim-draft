import { jsonResponse, readSession } from "../_shared/auth.js";

const GRID_HOST = /(^|\.)grid\.gg$/i;
const REDIRECT_STATUSES = new Set([301, 302, 307, 308]);

function isGridHost(hostname) {
  return GRID_HOST.test(hostname);
}

function gridBaseUrl(env) {
  const value = String(env.GRID_BASE_URL || "https://api.grid.gg").trim().replace(/\/+$/, "");
  const url = new URL(value);
  if (url.protocol !== "https:" || !isGridHost(url.hostname)
    || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid GRID base URL configuration.");
  }
  if (url.pathname.endsWith("/central-data/graphql")) {
    url.pathname = url.pathname.slice(0, -"/central-data/graphql".length) || "/";
  }
  return url.href.replace(/\/$/, "");
}

function safeIdentifier(value) {
  return typeof value === "string" && /^[\w-]{1,128}$/.test(value);
}

function safeFileName(value) {
  const name = String(value || "replay.rofl").split(/[\\/]/).pop();
  const safe = name.replace(/[^\w.-]+/g, "_").replace(/^\.+|\.+$/g, "");
  return safe.toLowerCase().endsWith(".rofl") ? safe : "";
}

async function downloadFromGrid(url, apiKey) {
  let currentUrl = new URL(url);
  if (currentUrl.protocol !== "https:" || !isGridHost(currentUrl.hostname)) {
    throw new Error("GRID returned a replay URL outside the trusted HTTPS GRID domain.");
  }

  let lastRedirectStatus = null;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const response = await fetch(currentUrl, {
      method: "GET",
      ...(redirects === 0 ? { headers: { "x-api-key": apiKey } } : {}),
      redirect: "manual",
    });
    if (!REDIRECT_STATUSES.has(response.status)) return response;

    lastRedirectStatus = response.status;
    const location = response.headers.get("location");
    if (!location) {
      const error = new Error("GRID replay redirect did not include a location.");
      error.httpStatus = response.status;
      throw error;
    }
    await response.body?.cancel();
    const nextUrl = new URL(location, currentUrl);
    if (nextUrl.protocol !== "https:" || nextUrl.username || nextUrl.password) {
      const error = new Error("GRID replay redirected to an unsafe URL.");
      error.httpStatus = response.status;
      throw error;
    }
    currentUrl = nextUrl;
  }
  const error = new Error("GRID replay download exceeded the redirect limit.");
  error.httpStatus = lastRedirectStatus;
  throw error;
}

function replayFailure(error, phase, status, responseStatus = 502, details) {
  console.error(`${error} (phase: ${phase}, HTTP status: ${status ?? "unavailable"}).`);
  const body = { error, phase, status };
  if (details) body.details = details;
  return jsonResponse(body, responseStatus);
}

function safeErrorMessage(error, apiKey) {
  let message = typeof error?.message === "string" ? error.message : "Unknown error.";
  if (apiKey) message = message.split(apiKey).join("[REDACTED]");
  return message.replace(/https?:\/\/[^\s"'<>]+/gi, "[URL redacted]");
}

export async function onRequestGet(context) {
  const request = context.request;
  const env = context.env;
  const apiKey = String(env.GRID_API_KEY || "").trim();
  const user = await readSession(request, env);
  if (!user) return jsonResponse({ error: "Authentication required." }, 401);
  if (!apiKey) return jsonResponse({ error: "GRID replay downloads are not configured." }, 503);

  const url = new URL(request.url);
  const seriesId = url.searchParams.get("seriesId") || "";
  const fileId = url.searchParams.get("fileId") || "";
  if (!safeIdentifier(seriesId) || !safeIdentifier(fileId)) {
    return jsonResponse({ error: "A valid seriesId and fileId are required." }, 400);
  }

  let phase = "listing";
  let failureStatus = null;
  try {
    const base = gridBaseUrl(env);
    const listUrl = `${base}/file-download/list/${encodeURIComponent(seriesId)}`;
    const listResponse = await fetch(listUrl, {
      method: "GET",
      headers: { "x-api-key": apiKey, accept: "application/json" },
      redirect: "manual",
    });
    failureStatus = listResponse.status;
    if (listResponse.status === 404) {
      return replayFailure("Replay file not found.", phase, 404, 404);
    }
    if (!listResponse.ok) {
      return replayFailure("Could not retrieve the GRID replay file.", phase, listResponse.status);
    }

    const listing = await listResponse.json();
    const file = Array.isArray(listing?.files)
      ? listing.files.find((candidate) => String(candidate?.id || "") === fileId)
      : null;
    const fileName = safeFileName(file?.fileName || file?.filename);
    const fileUrl = file?.fullURL || file?.url;
    if (!file || String(file.status || "").toLowerCase() !== "ready" || !fileName || !fileUrl) {
      return replayFailure("The requested ready replay file was not found.", phase, 404, 404);
    }

    phase = "download";
    failureStatus = null;
    const response = await downloadFromGrid(fileUrl, apiKey);
    failureStatus = response.status;
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return replayFailure("Could not download the GRID replay file.", phase, response.status);
    }

    return new Response(response.body, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const status = error?.httpStatus ?? failureStatus;
    const details = status === null || status === undefined
      ? safeErrorMessage(error, apiKey)
      : undefined;
    const message = phase === "listing"
      ? "Could not retrieve the GRID replay file."
      : "Could not download the GRID replay file.";
    return replayFailure(
      message,
      phase,
      status,
      502,
      details,
    );
  }
}
