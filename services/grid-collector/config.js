import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SERVICE_DIR = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(SERVICE_DIR, "../..");
export const PROCESSED_DIR = resolve(REPOSITORY_ROOT, "data/processed");
export const RAW_DIR = resolve(REPOSITORY_ROOT, "data/raw");
export const STATE_DIR = resolve(REPOSITORY_ROOT, "data/state");
export const TOURNAMENTS_CACHE = resolve(PROCESSED_DIR, "tournaments_2026.json");
export const MATCHES_PATH = resolve(PROCESSED_DIR, "matches.json");
export const COLLECTED_SERIES_PATH = resolve(STATE_DIR, "collected_series.json");
export const NO_LICENSE_SERIES_PATH = resolve(STATE_DIR, "no_license_series.json");
export const PRIVATE_DIR = resolve(REPOSITORY_ROOT, "data/private");
export const SCRIM_ARCHIVE_PATH = resolve(PRIVATE_DIR, "scrim_matches.json");

export async function loadEnvironment() {
  let contents;
  try {
    contents = await readFile(resolve(REPOSITORY_ROOT, ".env"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  for (const rawLine of contents.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trimStart();
    const separator = line.indexOf("=");
    if (separator < 1) continue;

    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (value.length >= 2 && ["'", '"'].includes(value[0]) && value.at(-1) === value[0]) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

export async function loadCollectorConfig() {
  const configPath = resolve(SERVICE_DIR, "tournaments_config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  if (!Number.isInteger(config.year) || !/^\d+$/.test(String(config.titleId))) {
    throw new Error("Collector configuration requires a numeric year and titleId.");
  }
  if (!Number.isInteger(config.pageSize) || config.pageSize < 1 || config.pageSize > 50) {
    throw new Error("GRID pageSize must be between 1 and 50.");
  }
  if (!Number.isInteger(config.requestDelayMs) || config.requestDelayMs < 500 || config.requestDelayMs > 1000) {
    throw new Error("GRID requestDelayMs must be between 500 and 1000.");
  }
  if (!Number.isInteger(config.dailyLookbackDays) || config.dailyLookbackDays < 1 || config.dailyLookbackDays > 30) {
    throw new Error("dailyLookbackDays must be an integer between 1 and 30.");
  }
  if (!Array.isArray(config.tournamentIds) || !config.tournamentIds.every((id) => typeof id === "string" || Number.isInteger(id))) {
    throw new Error("tournamentIds must be an array of GRID IDs.");
  }
  if (!config.tournamentNameKeywords || typeof config.tournamentNameKeywords !== "object") {
    throw new Error("tournamentNameKeywords must define target tournament names.");
  }
  return config;
}

export async function loadScrimCollectorConfig() {
  const configPath = resolve(SERVICE_DIR, "scrims_config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  if (!/^\d+$/.test(String(config.titleId))
    || !Array.isArray(config.teams)
    || config.teams.length === 0
    || config.teams.some((team) => (
      !/^\d+$/.test(String(team.id))
      || !["LCK", "LCK CL"].includes(team.tier)
      || typeof team.label !== "string"
      || !team.label
    ))) {
    throw new Error("Scrim collector configuration requires a titleId and verified team IDs.");
  }
  return config;
}

export function gridBaseUrl() {
  const value = (process.env.GRID_BASE_URL || "https://api.grid.gg").trim().replace(/\/+$/, "");
  const url = new URL(value);
  if (url.protocol !== "https:" || !/(^|\.)grid\.gg$/i.test(url.hostname)
    || url.username || url.password || url.search || url.hash) {
    throw new Error("GRID_BASE_URL must be an HTTPS GRID URL without credentials or query parameters.");
  }
  if (url.pathname.endsWith("/central-data/graphql")) {
    url.pathname = url.pathname.slice(0, -"/central-data/graphql".length) || "/";
  }
  return url.href.replace(/\/$/, "");
}

export function gridGraphqlUrl() {
  const base = gridBaseUrl();
  return base.endsWith("/central-data/graphql") ? base : `${base}/central-data/graphql`;
}

export function gridSeriesStateUrl() {
  const base = gridBaseUrl();
  return `${base}/live-data-feed/series-state/graphql`;
}
