import { jsonResponse, readSession } from "../_shared/auth.js";

const GRID_HOST = /(^|\.)grid\.gg$/i;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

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
  let headers = { "x-api-key": apiKey, accept: "application/octet-stream,*/*" };
  if (currentUrl.protocol !== "https:" || !isGridHost(currentUrl.hostname)) {
    throw new Error("GRID returned a replay URL outside the trusted HTTPS GRID domain.");
  }

  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const response = await fetch(currentUrl, { method: "GET", headers, redirect: "manual" });
    if (!REDIRECT_STATUSES.has(response.status)) return response;

    const location = response.headers.get("location");
    if (!location) throw new Error("GRID replay redirect did not include a location.");
    await response.body?.cancel();
    const nextUrl = new URL(location, currentUrl);
    if (nextUrl.protocol !== "https:" || nextUrl.username || nextUrl.password) {
      throw new Error("GRID replay redirected to an unsafe URL.");
    }
    if (nextUrl.origin !== currentUrl.origin) {
      headers = { accept: "application/octet-stream,*/*" };
    }
    currentUrl = nextUrl;
  }
  throw new Error("GRID replay download exceeded the redirect limit.");
}

export async function onRequestGet({ request, env }) {
  const user = await readSession(request, env);
  if (!user) return jsonResponse({ error: "Authentication required." }, 401);
  if (!env.GRID_API_KEY) return jsonResponse({ error: "GRID replay downloads are not configured." }, 503);

  const url = new URL(request.url);
  const seriesId = url.searchParams.get("seriesId") || "";
  const fileId = url.searchParams.get("fileId") || "";
  if (!safeIdentifier(seriesId) || !safeIdentifier(fileId)) {
    return jsonResponse({ error: "A valid seriesId and fileId are required." }, 400);
  }

  try {
    const base = gridBaseUrl(env);
    const listUrl = `${base}/file-download/list/${encodeURIComponent(seriesId)}`;
    const listResponse = await fetch(listUrl, {
      method: "GET",
      headers: { "x-api-key": env.GRID_API_KEY, accept: "application/json" },
      redirect: "error",
    });
    if (listResponse.status === 404) return jsonResponse({ error: "Replay file not found." }, 404);
    if (!listResponse.ok) {
      console.error(`GRID replay listing failed (HTTP ${listResponse.status}).`);
      return jsonResponse({ error: "Could not retrieve the GRID replay file." }, 502);
    }

    const listing = await listResponse.json();
    const file = Array.isArray(listing?.files)
      ? listing.files.find((candidate) => String(candidate?.id || "") === fileId)
      : null;
    const fileName = safeFileName(file?.fileName || file?.filename);
    const fileUrl = file?.fullURL || file?.url;
    if (!file || String(file.status || "").toLowerCase() !== "ready" || !fileName || !fileUrl) {
      return jsonResponse({ error: "The requested ready replay file was not found." }, 404);
    }

    const response = await downloadFromGrid(fileUrl, env.GRID_API_KEY);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      console.error(`GRID replay download failed (HTTP ${response.status}).`);
      return jsonResponse({ error: "Could not download the GRID replay file." }, 502);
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
    console.error("Could not stream GRID replay.", error);
    return jsonResponse({ error: "Could not download the GRID replay file." }, 502);
  }
}
