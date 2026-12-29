import { readFile } from "node:fs/promises";
import {
  SCRIM_ARCHIVE_PATH,
  loadEnvironment,
} from "./config.js";
import { writeJsonAtomically } from "./collector.js";

const KEY = "scrim-matches";
const BASE_URL = "https://api.cloudflare.com/client/v4";

function configuration() {
  const missing = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "SCRIM_KV_NAMESPACE_ID"]
    .filter((name) => !String(process.env[name] || "").trim());
  if (missing.length) {
    throw new Error(`Missing required private archive configuration: ${missing.join(", ")}.`);
  }
  const accountId = encodeURIComponent(process.env.CLOUDFLARE_ACCOUNT_ID.trim());
  const namespaceId = encodeURIComponent(process.env.SCRIM_KV_NAMESPACE_ID.trim());
  return {
    url: `${BASE_URL}/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values/${KEY}`,
    token: process.env.CLOUDFLARE_API_TOKEN.trim(),
  };
}

async function requestArchive(method, body) {
  const { url, token } = configuration();
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body } : {}),
  });
  if (!response.ok && !(method === "GET" && response.status === 404)) {
    await response.body?.cancel();
    throw new Error(`Cloudflare private SCRIM archive request failed (HTTP ${response.status}).`);
  }
  return response;
}

async function pullArchive() {
  const response = await requestArchive("GET");
  if (response.status === 404) {
    await writeJsonAtomically(SCRIM_ARCHIVE_PATH, {
      version: 1,
      updatedAt: null,
      matches: [],
    });
    console.log("Private SCRIM archive initialized.");
    return;
  }
  const archive = await response.json();
  if (!archive || !Array.isArray(archive.matches)
    || (archive.noLicenseSeries !== undefined && (
      !Array.isArray(archive.noLicenseSeries)
      || archive.noLicenseSeries.some((entry) => (
        !entry || typeof entry.seriesId !== "string" || !entry.seriesId
        || ![401, 403].includes(entry.httpStatus)
      ))
    ))) {
    throw new Error("Cloudflare private SCRIM archive is invalid.");
  }
  await writeJsonAtomically(SCRIM_ARCHIVE_PATH, archive);
  console.log(`Restored ${archive.matches.length} private SCRIM game(s).`);
}

async function pushArchive() {
  let archive;
  try {
    archive = JSON.parse(await readFile(SCRIM_ARCHIVE_PATH, "utf8"));
  } catch (error) {
    throw new Error("Private SCRIM archive is missing or invalid.", { cause: error });
  }
  if (!archive || !Array.isArray(archive.matches)) {
    throw new Error("Private SCRIM archive must contain a matches array.");
  }
  await requestArchive("PUT", JSON.stringify(archive));
  console.log(`Published ${archive.matches.length} private SCRIM game(s) to Cloudflare KV.`);
}

async function main() {
  await loadEnvironment();
  const [command] = process.argv.slice(2);
  if (!["--pull", "--push"].includes(command) || process.argv.length !== 3) {
    throw new Error("Choose exactly one command: --pull or --push.");
  }
  if (command === "--pull") await pullArchive();
  else await pushArchive();
}

main().catch((error) => {
  console.error(`Private SCRIM archive sync failed: ${error.message}`);
  process.exitCode = 1;
});
