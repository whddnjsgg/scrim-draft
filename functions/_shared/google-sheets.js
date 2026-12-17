const SHEET_NAME = "Drafts";
const CORE_HEADERS = [
  "record_id",
  "saved_at",
  "date",
  "patch_version",
  "game",
  "record_type",
  "our_team",
  "opponent_team",
  "blue_team",
  "red_team",
  "blue_first_pick",
  "red_first_pick",
  "result",
  "bans",
  "picks",
  "series_pierless_picks",
  "side_assignments",
  "draft_progress",
  "series_id",
  "league",
  "pick_positions",
];
const EXTRA_HEADERS = ["league_tier", "pick_players", "record_json"];
const REQUIRED_HEADERS = [...CORE_HEADERS, ...EXTRA_HEADERS];
const VALID_TIERS = new Set(["LCK", "LCK CL"]);
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const QUOTA_ERROR_MESSAGE = "요청이 일시적으로 몰려 데이터를 불러오지 못했습니다. 약 1분 후 다시 시도해 주세요.";
let cachedAccessToken = "";
let cachedAccessTokenExpiresAt = 0;
let cachedSigningKey;

function base64Url(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function columnName(columnNumber) {
  let number = columnNumber;
  let name = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
}

function sheetId(env) {
  const id = String(env.GOOGLE_SPREADSHEET_ID || "").trim();
  if (!id) throw new Error("GOOGLE_SPREADSHEET_ID is not configured.");
  return encodeURIComponent(id);
}

async function signingKey(env) {
  if (cachedSigningKey) return cachedSigningKey;
  const privateKey = String(env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "")
    .replace(/^"|"$/g, "")
    .replace(/\\n/g, "\n");
  if (!privateKey) throw new Error("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not configured.");
  const encoded = privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  cachedSigningKey = await crypto.subtle.importKey(
    "pkcs8",
    bytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return cachedSigningKey;
}

async function accessToken(env) {
  if (cachedAccessToken && cachedAccessTokenExpiresAt > Date.now() + 60_000) return cachedAccessToken;
  const email = String(env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
  if (!email) throw new Error("GOOGLE_SERVICE_ACCOUNT_EMAIL is not configured.");
  const issuedAt = Math.floor(Date.now() / 1000);
  const assertionBase = [
    base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" })),
    base64Url(JSON.stringify({
      iss: email,
      scope: GOOGLE_SCOPE,
      aud: "https://oauth2.googleapis.com/token",
      iat: issuedAt,
      exp: issuedAt + 3600,
    })),
  ].join(".");
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    await signingKey(env),
    new TextEncoder().encode(assertionBase),
  );
  const assertion = `${assertionBase}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== "string") {
    throw new Error(`Google service-account token request failed (HTTP ${response.status}).`);
  }
  cachedAccessToken = result.access_token;
  cachedAccessTokenExpiresAt = Date.now() + (Number(result.expires_in) || 3600) * 1000;
  return cachedAccessToken;
}

async function sheetsRequest(env, path, options = {}) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId(env)}${path}`;
  const request = {
    ...options,
    headers: {
      Authorization: `Bearer ${await accessToken(env)}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, request);
    const result = await response.json().catch(() => ({}));
    const googleError = result.error || {};
    const reasons = Array.isArray(googleError.errors)
      ? googleError.errors.map((entry) => (typeof entry?.reason === "string" ? entry.reason : "")).join(" ")
      : "";
    const quotaExceeded = response.status === 429
      || googleError.status === "RESOURCE_EXHAUSTED"
      || /quota exceeded|read requests per minute/i.test(googleError.message || "")
      || /quota|rateLimitExceeded|userRateLimitExceeded/i.test(reasons);
    if (response.ok) return result;
    if (quotaExceeded) {
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 2000 : 3000));
        continue;
      }
      const error = new Error(QUOTA_ERROR_MESSAGE);
      error.status = 429;
      error.code = "SHEETS_QUOTA_EXCEEDED";
      throw error;
    }
    const detail = typeof googleError.message === "string" ? googleError.message : `HTTP ${response.status}`;
    const error = new Error(`Google Sheets request failed: ${detail}`);
    error.status = response.status;
    throw error;
  }
  throw new Error("Google Sheets request failed after retries.");
}

function valuesUrl(range) {
  return `/values/${encodeURIComponent(range)}`;
}

async function readSheet(env) {
  const result = await sheetsRequest(env, valuesUrl(`'${SHEET_NAME}'!A:X`));
  const values = Array.isArray(result.values) ? result.values : [];
  let headers = (values[0] || []).map((value) => String(value || "").trim());
  if (!headers.length) {
    headers = [...REQUIRED_HEADERS];
    await sheetsRequest(env, `${valuesUrl(`'${SHEET_NAME}'!A1:${columnName(headers.length)}1`)}?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ majorDimension: "ROWS", values: [headers] }),
    });
  } else {
    const missingCore = CORE_HEADERS.filter((header) => !headers.includes(header));
    if (missingCore.length) {
      throw new Error(`Drafts is missing required columns: ${missingCore.join(", ")}.`);
    }
    const missingExtras = EXTRA_HEADERS.filter((header) => !headers.includes(header));
    if (missingExtras.length) {
      headers = [...headers, ...missingExtras];
      await sheetsRequest(env, `${valuesUrl(`'${SHEET_NAME}'!A1:${columnName(headers.length)}1`)}?valueInputOption=RAW`, {
        method: "PUT",
        body: JSON.stringify({ majorDimension: "ROWS", values: [headers] }),
      });
    }
  }
  return { headers, rows: values.slice(1) };
}

function valueFor(row, headers, name) {
  const index = headers.indexOf(name);
  return index < 0 ? "" : String(row[index] || "");
}

function parsePickPlayers(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function legacyActions(row, headers) {
  const actions = Array(20).fill(null);
  valueFor(row, headers, "side_assignments").split("|").forEach((assignment) => {
    const [slot, team, kind, id] = assignment.trim().split(":");
    const index = Number(slot) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= actions.length || !team || !kind || !id) return;
    actions[index] = { team, kind, id };
  });
  valueFor(row, headers, "pick_positions").split("|").forEach((assignment) => {
    const [team, id, lane] = assignment.trim().split(":");
    if (!team || !id || !lane) return;
    const action = actions.find((entry) => entry?.kind === "PICK" && entry.team === team && entry.id === id);
    if (action) action.lane = lane;
  });
  parsePickPlayers(valueFor(row, headers, "pick_players")).forEach((assignment) => {
    const action = actions.find((entry) => entry?.kind === "PICK"
      && entry.team === assignment.team && entry.id === assignment.champion);
    if (action && typeof assignment.player === "string") action.player = assignment.player;
  });
  return actions;
}

function recordFromRow(row, headers, rowNumber) {
  const storedJson = valueFor(row, headers, "record_json");
  let storedRecord = null;
  if (storedJson) {
    try {
      const parsed = JSON.parse(storedJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) storedRecord = parsed;
    } catch {
      storedRecord = null;
    }
  }
  const league = valueFor(row, headers, "league") || storedRecord?.league || "";
  const tier = valueFor(row, headers, "league_tier") || storedRecord?.leagueTier
    || (league === "LCK" ? "LCK" : "LCK CL");
  const actions = Array.isArray(storedRecord?.actions) ? storedRecord.actions : legacyActions(row, headers);
  const id = valueFor(row, headers, "record_id") || storedRecord?.id;
  if (!id || !VALID_TIERS.has(tier)) return null;
  return {
    ...(storedRecord || {}),
    id,
    savedAt: valueFor(row, headers, "saved_at") || storedRecord?.savedAt || "",
    date: valueFor(row, headers, "date") || storedRecord?.date || "",
    patchVersion: valueFor(row, headers, "patch_version") || storedRecord?.patchVersion || "",
    gameNumber: Number(valueFor(row, headers, "game") || storedRecord?.gameNumber) || 1,
    matchType: valueFor(row, headers, "record_type") || storedRecord?.matchType || "스크림",
    ourTeam: valueFor(row, headers, "our_team") || storedRecord?.ourTeam || "",
    opponentTeam: valueFor(row, headers, "opponent_team") || storedRecord?.opponentTeam || "",
    blueTeamName: valueFor(row, headers, "blue_team") || storedRecord?.blueTeamName || "",
    redTeamName: valueFor(row, headers, "red_team") || storedRecord?.redTeamName || "",
    firstPick: valueFor(row, headers, "blue_first_pick") || storedRecord?.firstPick || "선픽",
    redFirstPick: valueFor(row, headers, "red_first_pick") || storedRecord?.redFirstPick || "후픽",
    result: valueFor(row, headers, "result") || storedRecord?.result || "미정",
    seriesId: valueFor(row, headers, "series_id") || storedRecord?.seriesId || "",
    league: league || "KRX CL 스크림",
    leagueTier: tier,
    blueTeam: storedRecord?.blueTeam || "OUR",
    actions,
    seriesUsed: Array.isArray(storedRecord?.seriesUsed) ? storedRecord.seriesUsed : [],
    sheetsSynced: true,
    sheetsUpdatedRange: `'${SHEET_NAME}'!A${rowNumber}:X${rowNumber}`,
  };
}

function actionSummary(record, kind) {
  return (Array.isArray(record.actions) ? record.actions : [])
    .filter((entry) => entry?.kind === kind)
    .map((entry) => entry.noBan ? "노밴" : entry.id || "")
    .filter(Boolean)
    .join(", ") || "—";
}

function rowForRecord(record, headers) {
  const actions = Array.isArray(record.actions) ? record.actions : [];
  const pickPlayers = actions.flatMap((entry, index) => entry?.kind === "PICK" && entry.player
    ? [{ index: index + 1, team: entry.team, champion: entry.id, lane: entry.lane || "", player: entry.player }]
    : []);
  const fields = {
    record_id: record.id,
    saved_at: record.savedAt || new Date().toISOString(),
    date: record.date || "",
    patch_version: record.patchVersion || "",
    game: String(record.gameNumber || 1),
    record_type: record.matchType || "스크림",
    our_team: record.ourTeam || "",
    opponent_team: record.opponentTeam || "",
    blue_team: record.blueTeamName || "",
    red_team: record.redTeamName || "",
    blue_first_pick: record.firstPick || "",
    red_first_pick: record.redFirstPick || "",
    result: record.result || "",
    bans: actionSummary(record, "BAN"),
    picks: actionSummary(record, "PICK"),
    series_pierless_picks: Array.isArray(record.seriesUsed) ? record.seriesUsed.join(", ") : "",
    side_assignments: actions.flatMap((entry, index) => entry
      ? [`${index + 1}:${entry.team}:${entry.kind}:${entry.id || ""}`]
      : []).join(" | "),
    draft_progress: String(actions.filter(Boolean).length),
    series_id: record.seriesId || "",
    league: record.league || "",
    pick_positions: actions.filter((entry) => entry?.kind === "PICK")
      .map((entry) => `${entry.team}:${entry.id}:${entry.lane || ""}`).join(" | "),
    league_tier: VALID_TIERS.has(record.leagueTier) ? record.leagueTier : "LCK CL",
    pick_players: JSON.stringify(pickPlayers),
    record_json: JSON.stringify({ ...record, sheetsSynced: true, sheetsUpdatedRange: "" }),
  };
  return headers.map((header) => fields[header] ?? "");
}

function normalizeRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("Each record must be a JSON object.");
  }
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id || id.length > 200) throw new Error("Each record requires a valid id.");
  if (!VALID_TIERS.has(record.leagueTier)) throw new Error("Each record requires leagueTier LCK or LCK CL.");
  if (!Array.isArray(record.actions) || record.actions.length !== 20) {
    throw new Error("Each record must contain exactly 20 draft actions.");
  }
  const actions = record.actions.map((entry) => {
    if (entry === null) return null;
    const isNoBan = entry?.kind === "BAN" && entry.noBan === true;
    if (!entry || typeof entry !== "object" || !["BLUE", "RED"].includes(entry.team)
      || !["BAN", "PICK"].includes(entry.kind)
      || (typeof entry.id !== "string" && !isNoBan)) {
      throw new Error("The draft actions contain an invalid entry.");
    }
    return {
      ...entry,
      id: typeof entry.id === "string" ? entry.id : "",
      ...(typeof entry.player === "string" ? { player: entry.player.slice(0, 100) } : {}),
    };
  });
  return {
    ...record,
    id,
    actions,
    leagueTier: record.leagueTier,
    sheetsSynced: true,
    sheetsUpdatedRange: "",
  };
}

export async function readScrimRecords(env) {
  const { headers, rows } = await readSheet(env);
  return rows.flatMap((row, index) => {
    const record = recordFromRow(row, headers, index + 2);
    return record ? [record] : [];
  });
}

export async function writeScrimRecords(env, incomingRecords) {
  if (!Array.isArray(incomingRecords) || !incomingRecords.length || incomingRecords.length > 100) {
    throw new Error("Submit between 1 and 100 records at a time.");
  }
  const records = [...new Map(incomingRecords.map((record) => {
    const normalized = normalizeRecord(record);
    return [normalized.id, normalized];
  })).values()];
  const { headers, rows } = await readSheet(env);
  const rowById = new Map();
  rows.forEach((row, index) => {
    const id = valueFor(row, headers, "record_id");
    if (id && !rowById.has(id)) rowById.set(id, index + 2);
  });
  const updates = [];
  const additions = [];
  records.forEach((record) => {
    const row = rowForRecord(record, headers);
    const rowNumber = rowById.get(record.id);
    if (rowNumber) {
      updates.push({ range: `'${SHEET_NAME}'!A${rowNumber}:${columnName(headers.length)}${rowNumber}`, majorDimension: "ROWS", values: [row] });
    } else {
      additions.push(row);
    }
  });
  if (updates.length) {
    await sheetsRequest(env, "/values:batchUpdate", {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data: updates }),
    });
  }
  if (additions.length) {
    await sheetsRequest(env, `${valuesUrl(`'${SHEET_NAME}'!A:${columnName(headers.length)}`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: "POST",
      body: JSON.stringify({ majorDimension: "ROWS", values: additions }),
    });
  }
  return records.map((record) => ({ ...record, sheetsSynced: true }));
}

export async function deleteScrimRecord(env, id) {
  if (!id || id.length > 200) throw new Error("A valid record id is required.");
  const { headers, rows } = await readSheet(env);
  const rowIndex = rows.findIndex((row) => valueFor(row, headers, "record_id") === id);
  if (rowIndex < 0) return false;
  const metadata = await sheetsRequest(env, "?fields=sheets(properties(sheetId,title))");
  const sheet = metadata.sheets?.find((entry) => entry.properties?.title === SHEET_NAME);
  if (!Number.isInteger(sheet?.properties?.sheetId)) {
    throw new Error(`The ${SHEET_NAME} sheet tab was not found.`);
  }
  const sheetRowIndex = rowIndex + 1;
  await sheetsRequest(env, ":batchUpdate", {
    method: "POST",
    body: JSON.stringify({
      requests: [{
        deleteDimension: {
          range: {
            sheetId: sheet.properties.sheetId,
            dimension: "ROWS",
            startIndex: sheetRowIndex,
            endIndex: sheetRowIndex + 1,
          },
        },
      }],
    }),
  });
  return true;
}