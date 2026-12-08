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

function logExternalStorageAuthFailure(response, hostname) {
  if ([401, 403].includes(response.status)) {
    console.warn(`Replay storage authorization failed (host: ${hostname}, HTTP ${response.status}); not retrying with GRID credentials.`);
  }
}

async function downloadFromStorage(url, apiKey) {
  let currentUrl = new URL(url);
  if (currentUrl.protocol === "http:" && isGridHost(currentUrl.hostname)) currentUrl.protocol = "https:";
  if (currentUrl.protocol !== "https:" || currentUrl.username || currentUrl.password) {
    throw new Error("GRID replay redirected to an unsafe storage URL.");
  }

  if (!isGridHost(currentUrl.hostname)) {
    const response = await fetch(currentUrl, { method: "GET", redirect: "follow" });
    logExternalStorageAuthFailure(response, currentUrl.hostname);
    return response;
  }

  let lastRedirectStatus = null;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const response = await fetch(currentUrl, {
      method: "GET",
      headers: { "x-api-key": apiKey },
      redirect: "manual",
    });
    if (!REDIRECT_STATUSES.has(response.status)) return response;

    lastRedirectStatus = response.status;
    const location = response.headers.get("location");
    if (!location) return response;

    await response.body?.cancel();
    const nextUrl = new URL(location, currentUrl);
    if (nextUrl.protocol !== "https:" || nextUrl.username || nextUrl.password) {
      const error = new Error("GRID replay redirected to an unsafe storage URL.");
      error.httpStatus = response.status;
      throw error;
    }

    if (isGridHost(nextUrl.hostname)) {
      currentUrl = nextUrl;
      continue;
    }

    const storageResponse = await fetch(nextUrl, { method: "GET", redirect: "follow" });
    logExternalStorageAuthFailure(storageResponse, nextUrl.hostname);
    return storageResponse;
  }

  const error = new Error("GRID replay storage redirect limit exceeded.");
  error.httpStatus = lastRedirectStatus;
  throw error;
}

async function downloadFromGrid(url, apiKey) {
  const gridUrl = new URL(url);
  if (gridUrl.protocol === "http:" && isGridHost(gridUrl.hostname)) gridUrl.protocol = "https:";
  if (gridUrl.protocol !== "https:" || !isGridHost(gridUrl.hostname)
    || gridUrl.username || gridUrl.password) {
    throw new Error("GRID returned a replay URL outside the trusted HTTPS GRID domain.");
  }

  const response = await fetch(gridUrl, {
    method: "GET",
    headers: { "x-api-key": apiKey },
    redirect: "manual",
  });
  if (!REDIRECT_STATUSES.has(response.status)) {
    return { response, downloadStep: "grid-download" };
  }

  const location = response.headers.get("location");
  if (!location) return { response, downloadStep: "grid-download" };

  await response.body?.cancel();
  try {
    const storageUrl = new URL(location, gridUrl);
    const storageResponse = await downloadFromStorage(storageUrl, apiKey);
    return { response: storageResponse, downloadStep: "storage-redirect" };
  } catch (error) {
    const stageError = new Error(error?.message || "Storage redirect request failed.");
    stageError.httpStatus = error?.httpStatus;
    stageError.downloadStep = "storage-redirect";
    throw stageError;
  }
}

function replayFailure(error, phase, status, responseStatus = 502, details, errorBody, downloadStep) {
  console.error(`${error} (phase: ${phase}, HTTP status: ${status ?? "unavailable"}).`);
  const body = { error, phase, status };
  if (details) body.details = details;
  if (errorBody !== undefined) body.errorBody = errorBody;
  if (downloadStep) body.downloadStep = downloadStep;
  return jsonResponse(body, responseStatus);
}

function sanitizeSensitiveText(value, apiKey) {
  let text = String(value);
  if (apiKey) text = text.split(apiKey).join("[REDACTED]");
  return text
    .replace(/("(?:x-api-key|api[_-]?key|access[_-]?token|token|secret|signature|authorization)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .replace(/\b(x-api-key|api[_-]?key|access[_-]?token|token|secret|signature|authorization)\s*[:=]\s*["']?[^"',\s}]+/gi, "$1: [REDACTED]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL redacted]");
}

function safeErrorMessage(error, apiKey) {
  return sanitizeSensitiveText(
    typeof error?.message === "string" ? error.message : "Unknown error.",
    apiKey,
  );
}

async function readErrorBody(response, apiKey) {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks = [];
  const maxBytes = 4096;
  let byteLength = 0;
  let truncated = false;
  try {
    while (byteLength < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - byteLength;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        byteLength += remaining;
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      byteLength += value.byteLength;
      if (byteLength === maxBytes) {
        truncated = true;
        await reader.cancel();
      }
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = sanitizeSensitiveText(new TextDecoder().decode(bytes), apiKey);
  return truncated ? `${text} [truncated]` : text;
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
  let downloadStep = null;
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
    downloadStep = "grid-download";
    failureStatus = null;
    const downloadResult = await downloadFromGrid(fileUrl, apiKey);
    downloadStep = downloadResult.downloadStep;
    const response = downloadResult.response;
    failureStatus = response.status;
    if (!response.ok || !response.body) {
      const errorBody = await readErrorBody(response, apiKey);
      return replayFailure(
        "Could not download the GRID replay file.",
        phase,
        response.status,
        502,
        undefined,
        errorBody,
        downloadStep,
      );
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
      undefined,
      phase === "download" ? error?.downloadStep || downloadStep : undefined,
    );
  }
}
