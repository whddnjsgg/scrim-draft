import { readFile } from "node:fs/promises";
import { MATCHES_PATH } from "./config.js";

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function inspectDraft(match) {
  const issues = [];
  const actions = Array.isArray(match.actions) ? match.actions : [];
  const bans = actions.filter((action) => String(action?.kind || "").toUpperCase() === "BAN");
  const picks = actions.filter((action) => String(action?.kind || "").toUpperCase() === "PICK");
  const sequences = new Set();

  if (actions.length !== 20) issues.push(`expected 20 actions, found ${actions.length}`);
  if (bans.length !== 10) issues.push(`expected 10 BAN actions, found ${bans.length}`);
  if (picks.length !== 10) issues.push(`expected 10 PICK actions, found ${picks.length}`);

  for (const [index, action] of actions.entries()) {
    const sequence = Number(action?.sequenceNumber);
    if (!Number.isInteger(sequence) || sequence < 1 || sequence > 20 || sequences.has(sequence)) {
      issues.push(`action ${index + 1} has a missing, invalid, or duplicate sequenceNumber`);
    } else {
      sequences.add(sequence);
    }
    if (!["BLUE", "RED"].includes(String(action?.side || action?.team || "").toUpperCase())) {
      issues.push(`action ${index + 1} has no valid side`);
    }
    if (!isNonEmptyString(action?.championName) && !isNonEmptyString(action?.id)) {
      issues.push(`action ${index + 1} has no champion name or id`);
    }
  }

  if (sequences.size !== 20) issues.push(`expected 20 unique sequence numbers, found ${sequences.size}`);
  if (!Array.isArray(match.bans) || match.bans.length !== 10) {
    issues.push("bans array is missing or does not contain 10 entries");
  }
  if (!Array.isArray(match.picks) || match.picks.length !== 10) {
    issues.push("picks array is missing or does not contain 10 entries");
  }
  return issues;
}

export function analyzeProcessedMatches(matches) {
  if (!Array.isArray(matches)) throw new Error("matches.json must be a JSON array or contain a matches array.");

  const seriesIds = new Set();
  const tournamentStats = new Map();
  const dateValues = [];
  const draftIssues = [];
  const schemaIssues = [];

  for (const [index, match] of matches.entries()) {
    const label = isNonEmptyString(match?.id) ? match.id : `row ${index + 1}`;
    const seriesId = isNonEmptyString(match?.seriesId) ? match.seriesId : "";
    if (seriesId) seriesIds.add(seriesId);

    const tournamentName = isNonEmptyString(match?.tournamentName) ? match.tournamentName : "Unknown tournament";
    if (!tournamentStats.has(tournamentName)) {
      tournamentStats.set(tournamentName, { series: new Set(), games: 0 });
    }
    const tournament = tournamentStats.get(tournamentName);
    tournament.games += 1;
    if (seriesId) tournament.series.add(seriesId);

    if (validDate(match?.date)) dateValues.push(match.date);

    const requiredFields = [
      ["id", match?.id],
      ["seriesId", match?.seriesId],
      ["tournamentId", match?.tournamentId],
      ["tournamentName", match?.tournamentName],
      ["tournamentCategory", Array.isArray(match?.tournamentCategory) ? "present" : ""],
      ["date", validDate(match?.date) ? match.date : ""],
      ["patchVersion", typeof match?.patchVersion === "string" ? "present" : ""],
      ["gameNumber", Number.isInteger(match?.gameNumber) && match.gameNumber > 0 ? "present" : ""],
      ["blueTeamName", match?.blueTeamName],
      ["redTeamName", match?.redTeamName],
      ["winnerSide", ["BLUE", "RED"].includes(match?.winnerSide) ? match.winnerSide : ""],
      ["firstPickSide", ["BLUE", "RED"].includes(match?.firstPickSide) ? match.firstPickSide : ""],
      ["blueWin", typeof match?.blueWin === "boolean" ? "present" : ""],
    ];
    const missingFields = requiredFields
      .filter(([, value]) => !isNonEmptyString(value))
      .map(([field]) => field);
    if (missingFields.length) schemaIssues.push({ id: label, issues: [`missing or invalid ${missingFields.join(", ")}`] });
    if (match?.replayFile !== null && match?.replayFile !== undefined) {
      const replay = match.replayFile;
      const validReplayMetadata = replay
        && typeof replay === "object"
        && isNonEmptyString(replay.fileId)
        && isNonEmptyString(replay.seriesId)
        && replay.seriesId === match.seriesId
        && replay.gameNumber === match.gameNumber
        && isNonEmptyString(replay.fileName)
        && /\.rofl$/i.test(replay.fileName)
        && !("url" in replay)
        && !("fullURL" in replay);
      if (!validReplayMetadata) {
        schemaIssues.push({ id: label, issues: ["replayFile metadata is invalid or contains a source URL"] });
      }
    }

    const issues = inspectDraft(match || {});
    if (issues.length) draftIssues.push({ id: label, issues });
  }

  const sortedDates = dateValues.sort();
  return {
    emptyDataset: matches.length === 0,
    seriesCount: seriesIds.size,
    gameCount: matches.length,
    tournamentStats: [...tournamentStats.entries()]
      .map(([name, stats]) => ({ name, seriesCount: stats.series.size, gameCount: stats.games }))
      .sort((left, right) => left.name.localeCompare(right.name)),
    dateRange: sortedDates.length ? { start: sortedDates[0], end: sortedDates.at(-1) } : null,
    missingDateCount: matches.length - sortedDates.length,
    draftIssues,
    schemaIssues,
  };
}

function printIssues(title, groups) {
  console.log(`${title}: ${groups.length}`);
  groups.slice(0, 20).forEach(({ id, issues }) => {
    console.log(`  ${id}: ${issues.join("; ")}`);
  });
  if (groups.length > 20) console.log(`  ... and ${groups.length - 20} more`);
}

export async function verifyProcessedData() {
  let contents;
  try {
    contents = await readFile(MATCHES_PATH, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Processed match file not found: ${MATCHES_PATH}`);
    }
    throw error;
  }

  let payload;
  try {
    payload = JSON.parse(contents);
  } catch (error) {
    throw new Error("data/processed/matches.json contains invalid JSON.", { cause: error });
  }
  const matches = Array.isArray(payload) ? payload : payload?.matches;
  const summary = analyzeProcessedMatches(matches);

  console.log("GRID processed data verification");
  if (summary.emptyDataset) console.log("ERROR: No processed games found.");
  console.log(`Series: ${summary.seriesCount}`);
  console.log(`Games: ${summary.gameCount}`);
  console.log(`Date range: ${summary.dateRange ? `${summary.dateRange.start} - ${summary.dateRange.end}` : "N/A"}`);
  console.log(`Games with missing/invalid date: ${summary.missingDateCount}`);
  console.log("\nTournament distribution:");
  console.log("TOURNAMENT | SERIES | GAMES");
  summary.tournamentStats.forEach(({ name, seriesCount, gameCount }) => {
    console.log(`${name} | ${seriesCount} | ${gameCount}`);
  });
  console.log();
  printIssues("Games with incomplete BAN/PICK data", summary.draftIssues);
  printIssues("Games with app schema issues", summary.schemaIssues);
  if (summary.emptyDataset || summary.draftIssues.length || summary.schemaIssues.length) process.exitCode = 1;
}
