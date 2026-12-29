import { inflateRawSync } from "node:zlib";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { MATCHES_PATH, RAW_DIR } from "./config.js";
import { writeJsonAtomically } from "./collector.js";

const MAX_ZIP_ENTRIES = 1000;
const MAX_STATE_FILE_BYTES = 100 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES = 100 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 250 * 1024 * 1024;

function findEndOfCentralDirectory(buffer) {
  const minimumOffset = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= minimumOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error("State ZIP is missing its central directory.");
}

export function extractZipEntries(buffer) {
  const endOffset = findEndOfCentralDirectory(buffer);
  const entryCount = buffer.readUInt16LE(endOffset + 10);
  const centralSize = buffer.readUInt32LE(endOffset + 12);
  let offset = buffer.readUInt32LE(endOffset + 16);
  if (entryCount > MAX_ZIP_ENTRIES || centralSize > buffer.length || offset + centralSize > buffer.length) {
    throw new Error("State ZIP exceeds the supported archive limits.");
  }

  const entries = [];
  let totalBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error("State ZIP contains an invalid central directory entry.");
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const fileNameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const fileName = buffer.subarray(offset + 46, offset + 46 + fileNameLength).toString("utf8");
    offset += 46 + fileNameLength + extraLength + commentLength;

    if (fileName.endsWith("/")) continue;
    if (flags & 1) throw new Error("Encrypted State ZIP entries are not supported.");
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES || totalBytes + uncompressedSize > MAX_ZIP_TOTAL_BYTES) {
      throw new Error("State ZIP exceeds the supported uncompressed size.");
    }
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error("State ZIP contains an invalid local file header.");
    }
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) throw new Error("State ZIP entry is truncated.");

    const compressed = buffer.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
    else throw new Error(`State ZIP uses unsupported compression method ${method}.`);
    if (data.length !== uncompressedSize) throw new Error("State ZIP entry size does not match its directory.");
    totalBytes += data.length;
    entries.push({ name: fileName, data });
  }
  return entries;
}

function parseJsonOrJsonLines(buffer, label) {
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (jsonError) {
    const values = [];
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (!line.trim()) continue;
      try {
        values.push(JSON.parse(line));
      } catch (lineError) {
        throw new Error(`Invalid JSON or JSONL in ${label} at line ${index + 1}.`, { cause: lineError || jsonError });
      }
    }
    return values;
  }
}

function statesFromValue(value, result = []) {
  if (Array.isArray(value)) {
    value.forEach((item) => statesFromValue(item, result));
    return result;
  }
  if (!value || typeof value !== "object") return result;
  if (Array.isArray(value.games)) {
    result.push(value);
    return result;
  }
  if (value.seriesState) statesFromValue(value.seriesState, result);
  if (value.data?.seriesState) statesFromValue(value.data.seriesState, result);
  if (value.state?.seriesState) statesFromValue(value.state.seriesState, result);
  return result;
}

async function stateDocumentsFromFile(path) {
  const fileInfo = await stat(path);
  if (fileInfo.size > MAX_STATE_FILE_BYTES) {
    throw new Error(`State file exceeds the ${MAX_STATE_FILE_BYTES}-byte parser limit: ${path}`);
  }
  const buffer = await readFile(path);
  const isZip = buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50;
  const documents = [];
  if (!isZip) return parseJsonOrJsonLines(buffer, path);

  for (const entry of extractZipEntries(buffer)) {
    if (!/\.(?:json|jsonl)$/i.test(entry.name)) continue;
    documents.push(...parseJsonOrJsonLines(entry.data, entry.name));
  }
  return documents;
}

function valueAsText(value) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object") return String(value.name || value.id || value.champion || value.championName || "");
  return "";
}

function canonicalChampion(value) {
  return valueAsText(value).toLocaleLowerCase("en").replace(/[^a-z0-9]/g, "");
}

export function normalizeLane(value) {
  const lane = valueAsText(value).toLocaleUpperCase("en").replace(/[^A-Z]/g, "");
  if (["TOP", "TOPLANE"].includes(lane)) return "TOP";
  if (["JUNGLE", "JGL", "JUNGLER"].includes(lane)) return "JUNGLE";
  if (["MID", "MIDDLE", "MIDLANE"].includes(lane)) return "MID";
  if (["BOT", "BOTTOM", "ADC", "CARRY", "BOTTOMLANE"].includes(lane)) return "ADC";
  if (["SUP", "SUPPORT", "UTILITY"].includes(lane)) return "SUPPORT";
  return null;
}

function teamName(team) {
  return String(team?.name || team?.baseInfo?.name || team?.team?.name || "");
}

function teamSide(team) {
  const side = valueAsText(team?.side || team?.color).toLocaleUpperCase("en");
  return side === "BLUE" || side === "RED" ? side : null;
}

function completedWinner(teams) {
  if (!Array.isArray(teams) || teams.length < 2) return null;
  const winners = teams.filter((team) => team?.won === true || ["true", "1"].includes(String(team?.won).toLowerCase()));
  return winners.length === 1 ? winners[0] : null;
}

function playerLaneByChampion(team) {
  const lanes = new Map();
  for (const player of Array.isArray(team?.players) ? team.players : []) {
    const championKey = canonicalChampion(player?.character || player?.champion);
    if (!championKey) continue;
    const candidates = [
      player?.lane,
      player?.role,
      player?.position,
      player?.position?.lane,
      player?.position?.role,
      player?.roles,
      player?.role?.name,
    ].flat(Infinity).map(normalizeLane).filter(Boolean);
    const unique = [...new Set(candidates)];
    if (unique.length === 1) lanes.set(championKey, unique[0]);
  }
  return lanes;
}

function sideForAction(action, teams) {
  const drafterId = action?.drafter?.id ?? action?.drafterId ?? action?.team?.id;
  const drafterTeam = teams.find((team) => drafterId !== undefined && String(team.id) === String(drafterId));
  return teamSide(drafterTeam) || teamSide(action?.drafter) || teamSide(action?.team) || teamSide(action);
}

function hasCompleteDraft(game) {
  const teams = Array.isArray(game.teams) ? game.teams : [];
  const actions = (Array.isArray(game.draftActions) ? game.draftActions : [])
    .filter((action) => ["BAN", "PICK"].includes(String(action?.type || "").toUpperCase()));
  if (actions.length !== 20
    || actions.filter((action) => String(action.type).toUpperCase() === "BAN").length !== 10
    || actions.filter((action) => String(action.type).toUpperCase() === "PICK").length !== 10) {
    return false;
  }
  const sequences = new Set();
  for (const action of actions) {
    const sequence = Number(action.sequenceNumber);
    const draftable = action.draftable || action.champion || {};
    if (!Number.isInteger(sequence) || sequence < 1 || sequence > 20
      || sequences.has(sequence) || !sideForAction(action, teams)
      || !valueAsText(draftable)) {
      return false;
    }
    sequences.add(sequence);
  }
  return sequences.size === 20;
}

function gameDate(game, state, metadata) {
  const value = game.startedAt || game.startTime || state.startedAt || metadata.startTimeScheduled || "";
  return String(value).slice(0, 10);
}

function parseGame(game, index, state, metadata) {
  const teams = Array.isArray(game.teams) ? game.teams : [];
  const blueTeam = teams.find((team) => teamSide(team) === "BLUE");
  const redTeam = teams.find((team) => teamSide(team) === "RED");
  const winner = completedWinner(teams);
  const winnerSide = teamSide(winner);
  if (!blueTeam || !redTeam || !winner || !winnerSide) return null;

  const gameNumberValue = Number(game.sequenceNumber);
  const gameNumber = Number.isInteger(gameNumberValue) && gameNumberValue > 0 ? gameNumberValue : index + 1;
  const laneMaps = new Map(teams.map((team) => [String(team.id), playerLaneByChampion(team)]));
  const actions = (Array.isArray(game.draftActions) ? game.draftActions : [])
    .filter((action) => ["BAN", "PICK"].includes(String(action?.type || "").toUpperCase()))
    .map((action) => {
      const kind = String(action.type).toUpperCase();
      const side = sideForAction(action, teams);
      const draftable = action.draftable || action.champion || {};
      const championId = String(draftable.id || draftable.name || action.id || "");
      const championName = String(draftable.name || draftable.id || action.champion?.name || "");
      const drafterId = action?.drafter?.id ?? action?.drafterId ?? action?.team?.id;
      const playerLane = side && drafterId !== undefined
        ? laneMaps.get(String(drafterId))?.get(canonicalChampion(draftable))
        : null;
      const lane = kind === "PICK"
        ? normalizeLane(action.lane || action.role || action.position) || playerLane || null
        : null;
      return {
        sequenceNumber: Number(action.sequenceNumber) || null,
        kind,
        side,
        team: side,
        id: championId,
        championId,
        championName,
        lane,
      };
    })
    .filter((action) => action.championName)
    .sort((left, right) => (left.sequenceNumber || 0) - (right.sequenceNumber || 0));

  const firstAction = actions.find((action) => action.sequenceNumber === 1);
  const replay = (Array.isArray(metadata.files) ? metadata.files : []).find((file) =>
    file.kind === "replay"
    && String(file.status || "").toLowerCase() === "ready"
    && Number(file.gameNumber) === gameNumber
    && file.fileId
    && file.fileName);
  const patch = game.titleVersion || game.patchVersion || game.patch
    || state.titleVersion || state.patchVersion || state.patch
    || metadata.patchVersion || "";
  return {
    id: `${metadata.id}-${gameNumber}`,
    seriesId: String(metadata.id),
    tournamentId: String(metadata.tournamentId || ""),
    tournamentName: String(metadata.tournamentName || ""),
    tournamentCategory: Array.isArray(metadata.tournamentCategories) ? metadata.tournamentCategories : [],
    gameNumber,
    date: gameDate(game, state, metadata),
    patchVersion: valueAsText(patch),
    blueTeamName: teamName(blueTeam),
    redTeamName: teamName(redTeam),
    firstPickSide: firstAction?.side || null,
    firstPick: firstAction?.side === "BLUE" ? "선픽" : firstAction?.side === "RED" ? "후픽" : "미정",
    winnerSide,
    winnerTeamName: teamName(winner),
    blueWin: winnerSide === "BLUE",
    actions,
    bans: actions.filter((action) => action.kind === "BAN"),
    picks: actions.filter((action) => action.kind === "PICK"),
    replayFile: replay ? {
      fileId: String(replay.fileId),
      fileName: String(replay.fileName),
      seriesId: String(replay.seriesId || metadata.id),
      gameNumber,
    } : null,
    warnings: actions
      .filter((action) => action.kind === "PICK" && !action.lane)
      .map((action) => `No position found for ${action.championName}.`),
  };
}

export function parseSeriesState(rawValue, metadata = {}) {
  const states = statesFromValue(rawValue);
  const gamesById = new Map();
  for (const state of states) {
    for (const [index, game] of state.games.entries()) {
      const key = String(game.sequenceNumber || game.id || index);
      gamesById.set(key, { game, state, index });
    }
  }
  const orderedGames = [...gamesById.values()].sort((left, right) =>
    (Number(left.game.sequenceNumber) || left.index + 1) - (Number(right.game.sequenceNumber) || right.index + 1),
  );
  if (!orderedGames.length || orderedGames.some(({ game }) => !completedWinner(game.teams))) {
    return { completed: false, matches: [], reason: "State JSON does not contain a winner for every game." };
  }
  if (orderedGames.some(({ game }) => !hasCompleteDraft(game))) {
    return { completed: false, matches: [], reason: "State JSON does not contain all 20 ordered BAN/PICK actions for every game." };
  }

  const matches = orderedGames.map(({ game, state }, index) => parseGame(game, index, state, metadata));
  if (matches.some((match) => !match)) {
    return { completed: false, matches: [], reason: "A completed game is missing blue/red sides or winner side." };
  }
  return { completed: true, matches };
}

export function parseScrimSeriesState(rawValue, metadata = {}, files = []) {
  const states = statesFromValue(rawValue);
  const gamesById = new Map();
  for (const state of states) {
    for (const [index, game] of state.games.entries()) {
      const key = String(game.sequenceNumber || game.id || index);
      gamesById.set(key, { game, state, index });
    }
  }
  if (!gamesById.size) {
    return files
      .filter((file) => file.kind === "replay" && Number.isInteger(Number(file.gameNumber)) && Number(file.gameNumber) > 0)
      .map((file) => {
        const gameNumber = Number(file.gameNumber);
        const replayReady = String(file.status || "").toLowerCase() === "ready"
          && file.fileId
          && /\.rofl$/i.test(String(file.fileName || ""));
        return {
          id: `${metadata.id}-${gameNumber}`,
          seriesId: String(metadata.id),
          grid_series_id: String(metadata.id),
          tournamentId: "",
          tournamentName: metadata.teamLabel,
          seriesType: "SCRIM",
          teamTier: metadata.teamTier,
          gameNumber,
          date: String(metadata.startTimeScheduled || "").slice(0, 10),
          patchVersion: "",
          blueTeamName: "블루 진영 정보 없음",
          redTeamName: "레드 진영 정보 없음",
          firstPickSide: null,
          winnerSide: null,
          blueWin: null,
          actions: [],
          replayStatus: replayReady ? "READY" : "PENDING",
          replayFile: replayReady ? {
            fileId: String(file.fileId),
            fileName: String(file.fileName),
            seriesId: String(file.seriesId || metadata.id),
            gameNumber,
          } : null,
        };
      });
  }
  return [...gamesById.values()]
    .sort((left, right) =>
      (Number(left.game.sequenceNumber) || left.index + 1) - (Number(right.game.sequenceNumber) || right.index + 1),
    )
    .flatMap(({ game, state }, index) => {
      const teams = Array.isArray(game.teams) ? game.teams : [];
      const blueTeam = teams.find((team) => teamSide(team) === "BLUE");
      const redTeam = teams.find((team) => teamSide(team) === "RED");

      const gameNumberValue = Number(game.sequenceNumber);
      const gameNumber = Number.isInteger(gameNumberValue) && gameNumberValue > 0
        ? gameNumberValue
        : index + 1;
      const laneMaps = new Map(teams.map((team) => [String(team.id), playerLaneByChampion(team)]));
      const actions = (Array.isArray(game.draftActions) ? game.draftActions : [])
        .filter((action) => ["BAN", "PICK"].includes(String(action?.type || "").toUpperCase()))
        .map((action) => {
          const kind = String(action.type).toUpperCase();
          const side = sideForAction(action, teams);
          const draftable = action.draftable || action.champion || {};
          const championName = String(draftable.name || draftable.id || action.champion?.name || "");
          const sequenceNumber = Number(action.sequenceNumber);
          const drafterId = action?.drafter?.id ?? action?.drafterId ?? action?.team?.id;
          const playerLane = side && drafterId !== undefined
            ? laneMaps.get(String(drafterId))?.get(canonicalChampion(draftable))
            : null;
          return {
            sequenceNumber: Number.isInteger(sequenceNumber) && sequenceNumber > 0 ? sequenceNumber : null,
            kind,
            side,
            team: side,
            id: String(draftable.id || championName),
            championId: String(draftable.id || championName),
            championName,
            lane: kind === "PICK"
              ? normalizeLane(action.lane || action.role || action.position) || playerLane || null
              : null,
          };
        })
        .filter((action) => action.side && action.championName)
        .sort((left, right) => (left.sequenceNumber || 0) - (right.sequenceNumber || 0));
      const winner = completedWinner(teams);
      const winnerSide = teamSide(winner);
      const replay = files.find((file) =>
        file.kind === "replay"
        && String(file.status || "").toLowerCase() === "ready"
        && Number(file.gameNumber) === gameNumber
        && file.fileId
        && /\.rofl$/i.test(String(file.fileName || "")),
      );
      const pendingReplay = files.some((file) =>
        file.kind === "replay"
        && String(file.status || "").toLowerCase() !== "ready"
        && Number(file.gameNumber) === gameNumber,
      );
      const firstAction = actions.find((action) => action.sequenceNumber === 1);
      return [{
        id: `${metadata.id}-${gameNumber}`,
        seriesId: String(metadata.id),
        grid_series_id: String(metadata.id),
        tournamentId: "",
        tournamentName: metadata.teamLabel,
        seriesType: "SCRIM",
        teamTier: metadata.teamTier,
        gameNumber,
        date: gameDate(game, state, metadata),
        patchVersion: valueAsText(
          game.titleVersion || game.patchVersion || game.patch
          || state.titleVersion || state.patchVersion || state.patch || "",
        ),
        blueTeamName: blueTeam ? teamName(blueTeam) : "블루 진영 정보 없음",
        redTeamName: redTeam ? teamName(redTeam) : "레드 진영 정보 없음",
        participantNames: teams.map(teamName).filter(Boolean),
        firstPickSide: firstAction?.side || null,
        winnerSide,
        blueWin: winnerSide ? winnerSide === "BLUE" : null,
        actions,
        replayStatus: replay ? "READY" : pendingReplay ? "PENDING" : "MISSING",
        replayFile: replay ? {
          fileId: String(replay.fileId),
          fileName: String(replay.fileName),
          seriesId: String(replay.seriesId || metadata.id),
          gameNumber,
        } : null,
      }];
    });
}

export async function parseSeriesDirectory(seriesDir, metadata, { allowMissingFiles = false } = {}) {
  const details = JSON.parse(await readFile(join(seriesDir, "series.json"), "utf8"));
  const stateFiles = (details.files || []).filter((file) => file.kind === "state" && file.status === "ready");
  if (!stateFiles.length) {
    return { completed: false, matches: [], reason: "No ready State JSON file was listed." };
  }

  const documents = [];
  for (const file of stateFiles) {
    try {
      documents.push(...await stateDocumentsFromFile(join(seriesDir, file.localName)));
    } catch (error) {
      if (!allowMissingFiles || error.code !== "ENOENT") throw error;
    }
  }
  const rawState = documents.flatMap((document) => statesFromValue(document));
  if (!rawState.length) {
    return { completed: false, matches: [], reason: "State files did not contain seriesState.games." };
  }

  return parseSeriesState(rawState, {
    ...details,
    ...metadata,
    id: String(metadata.id || details.id),
    tournamentId: String(metadata.tournamentId || details.tournamentId || ""),
    tournamentName: metadata.tournamentName || details.tournamentName || "",
  });
}

export async function listRawSeries() {
  let tournamentDirectories;
  try {
    tournamentDirectories = await readdir(RAW_DIR, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const seriesEntries = [];
  for (const tournamentDirectory of tournamentDirectories.filter((entry) => entry.isDirectory())) {
    const tournamentPath = join(RAW_DIR, tournamentDirectory.name);
    const seriesDirectories = await readdir(tournamentPath, { withFileTypes: true });
    for (const seriesDirectory of seriesDirectories.filter((entry) => entry.isDirectory())) {
      const seriesDir = join(tournamentPath, seriesDirectory.name);
      let details;
      try {
        details = JSON.parse(await readFile(join(seriesDir, "series.json"), "utf8"));
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw new Error(`Could not read cached GRID series metadata at ${seriesDir}.`, { cause: error });
      }
      if (!details || typeof details.id !== "string" || typeof details.tournamentId !== "string") {
        throw new Error(`Cached GRID series metadata is invalid at ${seriesDir}.`);
      }
      seriesEntries.push({
        seriesDir,
        series: {
          ...details,
          id: details.id,
          tournamentId: details.tournamentId,
          tournamentName: details.tournamentName || "",
          tournamentCategories: Array.isArray(details.tournamentCategories) ? details.tournamentCategories : [],
        },
      });
    }
  }
  return seriesEntries;
}

export async function mergeProcessedMatches(newMatches, path = MATCHES_PATH) {
  let current = [];
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    current = Array.isArray(parsed) ? parsed : parsed.matches;
    if (!Array.isArray(current)) throw new Error(`${path} must contain a matches array.`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const byId = new Map(current.map((match) => [String(match.id), match]));
  newMatches.forEach((match) => byId.set(String(match.id), match));
  const merged = [...byId.values()].sort((left, right) =>
    String(left.date || "").localeCompare(String(right.date || ""))
    || String(left.tournamentName || "").localeCompare(String(right.tournamentName || ""))
    || String(left.gameNumber || "").localeCompare(String(right.gameNumber || "")),
  );
  await writeJsonAtomically(path, merged);
  return merged.length;
}

export async function loadProcessedSeriesIds() {
  let contents;
  try {
    contents = await readFile(MATCHES_PATH, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return new Set();
    throw error;
  }
  const parsed = JSON.parse(contents);
  const matches = Array.isArray(parsed) ? parsed : parsed?.matches;
  if (!Array.isArray(matches)) {
    throw new Error("data/processed/matches.json must contain a matches array.");
  }
  return new Set(matches.map((match) => match?.seriesId).filter((id) => typeof id === "string" && id));
}
