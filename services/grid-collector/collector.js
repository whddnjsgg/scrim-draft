import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  COLLECTED_SERIES_PATH,
  NO_LICENSE_SERIES_PATH,
  RAW_DIR,
  PROCESSED_DIR,
  STATE_DIR,
  TOURNAMENTS_CACHE,
  gridBaseUrl,
  gridGraphqlUrl,
  gridSeriesStateUrl,
} from "./config.js";

const SERIES_QUERY = `
query AllSeries($tournamentIds: [ID!]!, $first: Int!, $after: Cursor) {
  allSeries(
    filter: {
      tournament: {
        id: { in: $tournamentIds }
        includeChildren: { equals: true }
      }
      type: ESPORTS
    }
    first: $first
    after: $after
  ) {
    edges {
      node {
        id
        type
        startTimeScheduled
        tournament { id name }
        teams { baseInfo { id name } }
      }
    }
    pageInfo { endCursor hasNextPage }
  }
}
`;

const SCRIM_SERIES_QUERY = `
query ScrimSeries($titleId: ID!, $teamId: ID!, $first: Int!, $after: Cursor) {
  allSeries(
    filter: { titleId: $titleId, teamId: $teamId, type: SCRIM }
    first: $first
    after: $after
    orderBy: StartTimeScheduled
    orderDirection: DESC
  ) {
    edges {
      node {
        id
        type
        startTimeScheduled
        teams { baseInfo { id name } }
      }
    }
    pageInfo { endCursor hasNextPage }
  }
}
`;

const TOURNAMENTS_QUERY = `
query Tournaments($titleIds: [ID!], $first: Int!, $after: String) {
  tournaments(
    filter: { title: { id: { in: $titleIds } } }
    first: $first
    after: $after
  ) {
    edges { node { id name startDate endDate } }
    pageInfo { endCursor hasNextPage }
  }
}
`;

const SERIES_STATE_QUERY = `
query SeriesState($seriesId: ID!) {
  seriesState(id: $seriesId) {
    id
    startedAt
    games {
      id
      sequenceNumber
      startedAt
      teams { id name side won }
      draftActions {
        id
        type
        sequenceNumber
        drafter { id type }
        draftable { id type name }
      }
    }
  }
}
`;

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const GRID_HOST = /(^|\.)grid\.gg$/i;

export class GridNoLicenseError extends Error {
  constructor(status) {
    super(`GRID request is not licensed (HTTP ${status}).`);
    this.name = "GridNoLicenseError";
    this.status = status;
  }
}

export const sleep = (milliseconds) => new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));

function isGridHost(hostname) {
  return GRID_HOST.test(hostname);
}

function retryDelay(response, attempt, config, random = Math.random) {
  const retryAfter = response?.headers?.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.min(config.retry.maxDelayMs, Math.max(0, seconds * 1000));
    const timestamp = Date.parse(retryAfter);
    if (Number.isFinite(timestamp)) return Math.min(config.retry.maxDelayMs, Math.max(0, timestamp - Date.now()));
  }
  const exponential = Math.min(config.retry.maxDelayMs, config.retry.baseDelayMs * (2 ** (attempt - 1)));
  return Math.round(exponential * (0.8 + random() * 0.4));
}

async function fetchWithSafeRedirects(url, options, fetchImpl) {
  let currentUrl = new URL(url);
  let headers = { ...options.headers };

  if (currentUrl.protocol !== "https:" || !isGridHost(currentUrl.hostname)) {
    throw new Error("GRID returned a file URL outside the trusted HTTPS GRID domain.");
  }

  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const response = await fetchImpl(currentUrl, { ...options, headers, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;

    const location = response.headers.get("location");
    if (!location) throw new Error("GRID file download redirected without a Location header.");
    const nextUrl = new URL(location, currentUrl);
    if (nextUrl.protocol !== "https:") throw new Error("GRID file download redirected to a non-HTTPS URL.");
    if (nextUrl.origin !== currentUrl.origin) {
      headers = Object.fromEntries(
        Object.entries(headers).filter(([name]) => name.toLowerCase() !== "x-api-key"),
      );
    }
    currentUrl = nextUrl;
  }

  throw new Error("GRID file download exceeded the redirect limit.");
}

export async function requestWithRetry(url, options, config, {
  fetchImpl = globalThis.fetch,
  sleepFn = sleep,
  random = Math.random,
} = {}) {
  let lastError;
  for (let attempt = 1; attempt <= config.retry.maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetchWithSafeRedirects(url, options, fetchImpl);
      if (RETRYABLE_STATUS.has(response.status)) {
        const delay = retryDelay(response, attempt, config, random);
        await response.body?.cancel();
        if (attempt === config.retry.maxAttempts) {
          throw new Error(`GRID request failed after ${attempt} attempts (HTTP ${response.status}).`);
        }
        await sleepFn(delay);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) {
          throw new GridNoLicenseError(response.status);
        }
        throw new Error(`GRID request failed with HTTP ${response.status}.`);
      }
      if (config.requestDelayMs) await sleepFn(config.requestDelayMs);
      return response;
    } catch (error) {
      if (error instanceof GridNoLicenseError) throw error;
      if (error.message.startsWith("GRID request failed with HTTP ")) throw error;
      lastError = error;
      if (attempt === config.retry.maxAttempts) break;
      await sleepFn(retryDelay(response, attempt, config, random));
    }
  }
  throw new Error(`GRID request failed after retries: ${lastError?.message || "network error"}`, { cause: lastError });
}

async function responseJson(url, options, config, retryGraphqlErrors = false) {
  const maxAttempts = retryGraphqlErrors ? config.retry.maxAttempts : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await requestWithRetry(url, options, config);
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new Error("GRID returned invalid JSON.", { cause: error });
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("GRID response must be a JSON object.");
    }

    const errors = Array.isArray(payload.errors) ? payload.errors : [];
    if (errors.length) {
      const messages = errors.map((item) => String(item?.message || "Unknown GraphQL error"));
      if (retryGraphqlErrors && /rate limit|too many requests/i.test(messages.join(" "))) {
        if (attempt < maxAttempts) {
          await sleep(retryDelay(null, attempt, config));
          continue;
        }
      }
      throw new Error(`GRID GraphQL request failed: ${messages.join("; ")}`);
    }
    return payload;
  }
  throw new Error("GRID GraphQL request failed after rate-limit retries.");
}

export async function graphqlRequest(query, variables, config, url = gridGraphqlUrl()) {
  const payload = await responseJson(
    url,
    {
      method: "POST",
      headers: {
        "x-api-key": process.env.GRID_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ query, variables }),
    },
    config,
    true,
  );
  if (!payload.data || typeof payload.data !== "object") {
    throw new Error("GRID GraphQL response is missing its data object.");
  }
  return payload.data;
}

export async function fetchSeriesState(seriesId, config) {
  const data = await graphqlRequest(
    SERIES_STATE_QUERY,
    { seriesId: String(seriesId) },
    config,
    gridSeriesStateUrl(),
  );
  if (!data.seriesState || typeof data.seriesState !== "object") {
    throw new Error(`GRID Series State response is missing seriesState for series ${seriesId}.`);
  }
  return data.seriesState;
}

export function isInTargetYear(tournament, year) {
  const startYear = String(tournament.startDate || "").slice(0, 4);
  const endYear = String(tournament.endDate || "").slice(0, 4);
  return startYear === String(year) || endYear === String(year);
}

export function isWithinDailyWindow(series, now = Date.now(), lookbackDays = 3) {
  const timestamp = Date.parse(series.startTimeScheduled || "");
  if (!Number.isFinite(timestamp)) return false;
  const windowStart = now - lookbackDays * 24 * 60 * 60 * 1000;
  return timestamp >= windowStart && timestamp <= now;
}

export function matchedTournamentCategories(name, keywordGroups) {
  const normalized = name.toLocaleLowerCase("en");
  return Object.entries(keywordGroups)
    .filter(([, keywords]) => keywords.some((keyword) => normalized.includes(String(keyword).toLocaleLowerCase("en"))))
    .map(([category]) => category);
}

export function isInternationalSeries(series, config) {
  const categories = Array.isArray(series?.tournamentCategories) && series.tournamentCategories.length
    ? series.tournamentCategories
    : matchedTournamentCategories(series?.tournamentName || "", config.tournamentNameKeywords);
  return categories.includes("International");
}

export async function discoverTargetTournaments(config) {
  const discovered = [];
  const configuredIds = new Set(config.tournamentIds.map(String));
  let cursor = null;
  for (let pageNumber = 0; pageNumber < 500; pageNumber += 1) {
    const data = await graphqlRequest(TOURNAMENTS_QUERY, {
      titleIds: [String(config.titleId)],
      first: Math.min(config.pageSize, 50),
      after: cursor,
    }, config);
    const block = data.tournaments;
    if (!block || !Array.isArray(block.edges) || !block.pageInfo) {
      throw new Error("GRID tournament response is missing edges or pageInfo.");
    }

    for (const edge of block.edges) {
      const item = edge?.node;
      if (!item || item.id === undefined || typeof item.name !== "string") {
        throw new Error("GRID returned a malformed tournament entry.");
      }
      if (!isInTargetYear(item, config.year)) continue;
      const categories = matchedTournamentCategories(item.name, config.tournamentNameKeywords);
      if (categories.length || configuredIds.has(String(item.id))) {
        discovered.push({
          id: String(item.id),
          name: item.name,
          categories: categories.length ? categories : ["Configured"],
          startDate: item.startDate || null,
          endDate: item.endDate || null,
        });
      }
    }

    if (!block.pageInfo.hasNextPage) break;
    const nextCursor = block.pageInfo.endCursor;
    if (typeof nextCursor !== "string" || !nextCursor || nextCursor === cursor) {
      throw new Error("GRID returned an invalid tournament pagination cursor.");
    }
    cursor = nextCursor;
    if (pageNumber === 499) throw new Error("GRID tournament pagination exceeded 500 pages.");
  }

  const byId = new Map(discovered.map((item) => [item.id, item]));
  for (const idValue of config.tournamentIds) {
    const id = String(idValue);
    const match = byId.get(id);
    if (!match) {
      throw new Error(`Configured tournamentId ${id} was not found among matching ${config.year} tournaments.`);
    }
  }

  const tournaments = [...byId.values()].sort((left, right) =>
    (left.startDate || "").localeCompare(right.startDate || "") || left.name.localeCompare(right.name),
  );
  await mkdir(PROCESSED_DIR, { recursive: true });
  await writeJsonAtomically(TOURNAMENTS_CACHE, tournaments.map(({ id, name }) => ({ id, name })));
  return tournaments;
}

export async function fetchSeriesForTournament(tournament, config) {
  const collected = new Map();
  let cursor = null;
  for (let pageNumber = 0; pageNumber < 500; pageNumber += 1) {
    const data = await graphqlRequest(SERIES_QUERY, {
      tournamentIds: [String(tournament.id)],
      first: Math.min(config.pageSize, 50),
      after: cursor,
    }, config);
    const block = data.allSeries;
    if (!block || !Array.isArray(block.edges) || !block.pageInfo) {
      throw new Error(`GRID series response for tournament ${tournament.id} is missing edges or pageInfo.`);
    }

    for (const edge of block.edges) {
      const item = edge?.node;
      if (!item || item.id === undefined) throw new Error("GRID returned a malformed series entry.");
      if (item.type && String(item.type).toUpperCase() !== "ESPORTS") continue;
      const actualTournamentId = String(item.tournament?.id || tournament.id);
      collected.set(String(item.id), {
        id: String(item.id),
        tournamentId: actualTournamentId,
        tournamentName: item.tournament?.name || tournament.name,
        tournamentCategories: tournament.categories || [],
        targetTournamentId: String(tournament.id),
        targetTournamentName: tournament.name,
        startTimeScheduled: item.startTimeScheduled || null,
        teams: Array.isArray(item.teams)
          ? item.teams.map((team) => team?.baseInfo?.name).filter(Boolean)
          : [],
      });
    }

    if (!block.pageInfo.hasNextPage) break;
    const nextCursor = block.pageInfo.endCursor;
    if (typeof nextCursor !== "string" || !nextCursor || nextCursor === cursor) {
      throw new Error(`GRID returned an invalid series cursor for tournament ${tournament.id}.`);
    }
    cursor = nextCursor;
    if (pageNumber === 499) throw new Error(`GRID series pagination exceeded 500 pages for tournament ${tournament.id}.`);
  }
  return [...collected.values()];
}

export async function fetchScrimSeriesForTeam(team, scrimConfig, config, { since = 0 } = {}) {
  const collected = new Map();
  let cursor = null;
  let reachedWindowStart = false;
  for (let pageNumber = 0; pageNumber < 500; pageNumber += 1) {
    const data = await graphqlRequest(SCRIM_SERIES_QUERY, {
      titleId: String(scrimConfig.titleId),
      teamId: String(team.id),
      first: Math.min(config.pageSize, 50),
      after: cursor,
    }, config);
    const block = data.allSeries;
    if (!block || !Array.isArray(block.edges) || !block.pageInfo) {
      throw new Error(`GRID SCRIM response for team ${team.id} is missing edges or pageInfo.`);
    }

    for (const edge of block.edges) {
      const item = edge?.node;
      if (!item || item.id === undefined || String(item.type || "").toUpperCase() !== "SCRIM") continue;
      const scheduledAt = Date.parse(item.startTimeScheduled || "");
      if (since && Number.isFinite(scheduledAt) && scheduledAt < since) {
        reachedWindowStart = true;
        continue;
      }
      const teams = Array.isArray(item.teams)
        ? item.teams.map((entry) => entry?.baseInfo).filter((entry) => entry?.id !== undefined)
        : [];
      if (!teams.some((entry) => String(entry.id) === String(team.id))) continue;
      collected.set(String(item.id), {
        id: String(item.id),
        tournamentId: `scrim-${team.id}`,
        tournamentName: team.label,
        type: "SCRIM",
        titleId: String(scrimConfig.titleId),
        startTimeScheduled: item.startTimeScheduled || null,
        teamTier: team.tier,
        teamLabel: team.label,
        targetTeamId: String(team.id),
        teams: teams.map(({ id, name }) => ({ id: String(id), name: String(name || "") })),
      });
    }

    if (reachedWindowStart || !block.pageInfo.hasNextPage) break;
    const nextCursor = block.pageInfo.endCursor;
    if (typeof nextCursor !== "string" || !nextCursor || nextCursor === cursor) {
      throw new Error(`GRID returned an invalid SCRIM series cursor for team ${team.id}.`);
    }
    cursor = nextCursor;
    if (pageNumber === 499) throw new Error(`GRID SCRIM pagination exceeded 500 pages for team ${team.id}.`);
  }
  return [...collected.values()];
}

export function classifyGridFile(file) {
  const id = String(file?.id || "").toLowerCase();
  const name = String(file?.fileName || file?.filename || "").toLowerCase();
  const label = `${id} ${name}`;
  if (name.endsWith(".rofl") || id.startsWith("replay-") && name.includes(".rofl")) return "replay";
  if (label.includes("state") && (label.includes("json") || id.startsWith("state"))) return "state";
  if (label.includes("event") || label.includes("livestats")) {
    if (label.includes("riot") || label.includes("grid")) return "events";
  }
  return null;
}

export function gameNumberForGridFile(file, seriesId) {
  const id = String(file?.id || "");
  const fileName = String(file?.fileName || file?.filename || "");
  const idMatch = /(?:^|[-_])game[-_]?(\d+)(?:$|[-_.])/i.exec(id);
  const escapedSeriesId = String(seriesId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const nameMatch = new RegExp(`${escapedSeriesId}[-_](\\d+)(?:[-_.]|$)`, "i").exec(fileName);
  const number = Number(idMatch?.[1] || nameMatch?.[1]);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function safePathSegment(value) {
  const result = String(value).replace(/[^\w.-]+/g, "_").replace(/^\.+|\.+$/g, "");
  if (!result || result === "." || result === "..") throw new Error("GRID returned an unsafe path identifier.");
  return result;
}

function safeFileName(value, id) {
  const fileName = basename(String(value || id || "grid-file"));
  const clean = fileName.replace(/[^\w.-]+/g, "_").replace(/^\.+|\.+$/g, "");
  return clean || `${safePathSegment(id)}.bin`;
}

function validateFileUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || !isGridHost(url.hostname)) {
    throw new Error("GRID file listing contained a URL outside the trusted HTTPS GRID domain.");
  }
  return url.href;
}

export async function downloadFile(url, destination, config) {
  const temporary = `${destination}.part`;
  let lastError;
  for (let attempt = 1; attempt <= config.retry.maxAttempts; attempt += 1) {
    try {
      const response = await requestWithRetry(
        validateFileUrl(url),
        {
          method: "GET",
          headers: { "x-api-key": process.env.GRID_API_KEY, accept: "application/octet-stream,*/*" },
        },
        config,
      );
      if (!response.body) throw new Error("GRID file download returned an empty body.");
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: "w" }));
      await rename(temporary, destination);
      return;
    } catch (error) {
      lastError = error;
      await rm(temporary, { force: true });
      if (error instanceof GridNoLicenseError) throw error;
      if (attempt === config.retry.maxAttempts) break;
      await sleep(Math.min(config.retry.maxDelayMs, config.retry.baseDelayMs * (2 ** (attempt - 1))));
    }
  }
  throw new Error(`GRID file download failed after retries: ${lastError?.message || "network error"}`, { cause: lastError });
}

export async function collectSeriesFiles(series, config, {
  downloadKinds = ["state", "events"],
  downloadFileIds = null,
} = {}) {
  const requestedKinds = new Set(downloadKinds);
  const requestedFileIds = downloadFileIds ? new Set(downloadFileIds.map(String)) : null;
  const safeTournamentId = safePathSegment(series.tournamentId);
  const safeSeriesId = safePathSegment(series.id);
  const seriesDir = resolve(RAW_DIR, safeTournamentId, safeSeriesId);
  await mkdir(seriesDir, { recursive: true });

  const base = gridBaseUrl();
  const listUrl = `${base}/file-download/list/${encodeURIComponent(series.id)}`;
  const payload = await responseJson(
    listUrl,
    {
      method: "GET",
      headers: {
        "x-api-key": process.env.GRID_API_KEY,
        accept: "application/json",
      },
    },
    config,
  );
  if (!Array.isArray(payload.files)) throw new Error(`GRID file list for series ${series.id} is missing files[].`);

  const relevant = payload.files
    .filter((file) => classifyGridFile(file))
    .map((file) => ({
      id: String(file.id || ""),
      fileId: String(file.id || ""),
      fileName: String(file.fileName || file.filename || file.id || "grid-file"),
      status: String(file.status || "").toLowerCase(),
      kind: classifyGridFile(file),
      gameNumber: classifyGridFile(file) === "replay" ? gameNumberForGridFile(file, series.id) : null,
      fullURL: file.fullURL || file.url || "",
    }));

  const reservedNames = new Set();
  for (const file of relevant) {
    let localName = safeFileName(file.fileName, file.id);
    if (reservedNames.has(localName)) localName = `${safePathSegment(file.id)}-${localName}`;
    if (reservedNames.has(localName)) throw new Error(`GRID returned duplicate filenames for series ${series.id}.`);
    reservedNames.add(localName);
    file.localName = localName;
  }

  await writeJsonAtomically(join(seriesDir, "series.json"), {
    ...series,
    files: relevant.map(({ id, fileId, fileName, status, kind, gameNumber, localName }) => ({
      id,
      fileId,
      fileName,
      seriesId: String(series.id),
      status,
      kind,
      gameNumber,
      ...(localName ? { localName } : {}),
    })),
  });

  for (const file of relevant) {
    if (file.status !== "ready" || !requestedKinds.has(file.kind)
      || (requestedFileIds && !requestedFileIds.has(file.fileId))) continue;
    if (!file.fullURL) throw new Error(`GRID file ${file.fileName} is ready but has no fullURL.`);
    const destination = join(seriesDir, file.localName);
    let existing;
    try {
      existing = await stat(destination);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (existing?.isFile() && existing.size > 0) continue;
    await downloadFile(file.fullURL, destination, config);
  }

  const stateFiles = relevant.filter((file) => file.kind === "state");
  const pendingFiles = relevant.filter((file) => requestedKinds.has(file.kind)
    && (!requestedFileIds || requestedFileIds.has(file.fileId))
    && file.status !== "ready");
  return {
    seriesDir,
    relevantFiles: relevant.length,
    readyStateFiles: stateFiles.filter((file) => file.status === "ready").length,
    pendingFiles: pendingFiles.length,
    files: relevant.map(({ id, fileId, fileName, status, kind, gameNumber, seriesId }) => ({
      id,
      fileId,
      fileName,
      status,
      kind,
      gameNumber,
      seriesId,
    })),
  };
}

export async function loadCollectedSeries() {
  let contents;
  try {
    contents = await readFile(COLLECTED_SERIES_PATH, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return new Set();
    throw error;
  }
  const parsed = JSON.parse(contents);
  const ids = Array.isArray(parsed) ? parsed : parsed.completedSeriesIds;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
    throw new Error("data/state/collected_series.json has an invalid completedSeriesIds list.");
  }
  return new Set(ids);
}

export async function saveCollectedSeries(ids) {
  await mkdir(STATE_DIR, { recursive: true });
  await writeJsonAtomically(COLLECTED_SERIES_PATH, {
    completedSeriesIds: [...ids].sort(),
    updatedAt: new Date().toISOString(),
  });
}

export async function loadNoLicenseSeries(path = NO_LICENSE_SERIES_PATH) {
  let contents;
  try {
    contents = await readFile(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return new Map();
    throw error;
  }
  const parsed = JSON.parse(contents);
  const entries = parsed?.noLicenseSeries;
  if (!Array.isArray(entries) || entries.some((entry) => (
    !entry || typeof entry.seriesId !== "string" || !entry.seriesId
    || ![401, 403].includes(entry.httpStatus)
  ))) {
    throw new Error("data/state/no_license_series.json has an invalid noLicenseSeries list.");
  }
  return new Map(entries.map((entry) => [entry.seriesId, entry]));
}

export async function saveNoLicenseSeries(series, path = NO_LICENSE_SERIES_PATH) {
  const noLicenseSeries = [...series.entries()]
    .map(([seriesId, entry]) => ({ ...entry, seriesId }))
    .sort((left, right) => left.seriesId.localeCompare(right.seriesId));
  await mkdir(dirname(path), { recursive: true });
  await writeJsonAtomically(path, {
    noLicenseSeries,
    updatedAt: new Date().toISOString(),
  });
}

export async function writeJsonAtomically(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, path);
}
