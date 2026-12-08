import { mkdir } from "node:fs/promises";
import {
  COLLECTED_SERIES_PATH,
  PROCESSED_DIR,
  loadCollectorConfig,
  loadEnvironment,
} from "./config.js";
import {
  collectSeriesFiles,
  discoverTargetTournaments,
  fetchSeriesState,
  fetchSeriesForTournament,
  GridNoLicenseError,
  isInternationalSeries,
  isWithinDailyWindow,
  loadCollectedSeries,
  loadNoLicenseSeries,
  saveCollectedSeries,
  saveNoLicenseSeries,
} from "./collector.js";
import {
  listRawSeries,
  loadProcessedSeriesIds,
  mergeProcessedMatches,
  parseSeriesDirectory,
  parseSeriesState,
} from "./parser.js";
import { verifyProcessedData } from "./verify.js";

function usage() {
  console.log([
    "GRID tournament collector",
    "",
    "  node main.js --backfill             Discover target tournaments and collect completed series",
    "  node main.js --daily                Collect uncaptured series scheduled in the last three days",
    "  node main.js --reparse              Reparse cached series; fetch missing State files only",
    "  node main.js --discover-tournaments Refresh the 2026 target tournament cache only",
    "  node main.js --verify               Summarize and validate processed matches",
    "",
    "GRID_API_KEY is read from the environment or the repository-root .env file.",
  ].join("\n"));
}

function printTournaments(tournaments) {
  const rows = tournaments.map((item) => [item.id, item.name, item.categories.join(", ")]);
  const headers = ["ID", "TOURNAMENT", "CATEGORY"];
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index].length)),
  );
  console.log(headers.map((header, index) => header.padEnd(widths[index])).join(" | "));
  console.log(widths.map((width) => "-".repeat(width)).join("-+-"));
  rows.forEach((row) => console.log(row.map((value, index) => value.padEnd(widths[index])).join(" | ")));
}

function isScheduledInFuture(series) {
  if (!series.startTimeScheduled) return false;
  const timestamp = Date.parse(series.startTimeScheduled);
  return Number.isFinite(timestamp) && timestamp > Date.now();
}

async function collectMatches(config, { daily = false } = {}) {
  const tournaments = await discoverTargetTournaments(config);
  if (!tournaments.length) {
    throw new Error("No 2026 League of Legends tournaments matched tournaments_config.json.");
  }
  printTournaments(tournaments);

  const collectedIds = await loadCollectedSeries();
  for (const id of await loadProcessedSeriesIds()) collectedIds.add(id);
  const noLicenseSeries = await loadNoLicenseSeries();
  const seriesById = new Map();
  for (const tournament of tournaments) {
    const series = await fetchSeriesForTournament(tournament, config);
    series.forEach((item) => seriesById.set(item.id, item));
  }
  let removedDomesticNoLicense = false;
  for (const [id, entry] of noLicenseSeries) {
    if (!isInternationalSeries(seriesById.get(id) || entry, config)) {
      noLicenseSeries.delete(id);
      removedDomesticNoLicense = true;
    }
  }
  if (removedDomesticNoLicense) await saveNoLicenseSeries(noLicenseSeries);
  for (const id of noLicenseSeries.keys()) collectedIds.add(id);

  const candidates = [...seriesById.values()]
    .filter((series) => !collectedIds.has(series.id) && !isScheduledInFuture(series))
    .filter((series) => !daily || isWithinDailyWindow(
      series,
      Date.now(),
      config.dailyLookbackDays,
    ))
    .sort((left, right) =>
      String(left.startTimeScheduled || "").localeCompare(String(right.startTimeScheduled || "")),
    );
  const runType = daily ? `last ${config.dailyLookbackDays} days` : "all dates";
  console.log(`\nFound ${seriesById.size} series; ${candidates.length} require collection (${runType}).`);

  let processed = 0;
  let skipped = 0;
  let failed = 0;
  for (const [index, series] of candidates.entries()) {
    const label = `${series.tournamentName} / ${series.id}`;
    try {
      const downloads = await collectSeriesFiles(series, config);
      if (!downloads.relevantFiles || !downloads.readyStateFiles) {
        console.log(`[${index + 1}/${candidates.length}] Waiting for State JSON: ${label}`);
        skipped += 1;
        continue;
      }
      if (downloads.pendingFiles) {
        console.log(`[${index + 1}/${candidates.length}] Waiting for ${downloads.pendingFiles} GRID file(s): ${label}`);
        skipped += 1;
        continue;
      }

      const parsed = await parseSeriesDirectory(downloads.seriesDir, series);
      if (!parsed.completed) {
        console.log(`[${index + 1}/${candidates.length}] Not complete yet: ${label} (${parsed.reason})`);
        skipped += 1;
        continue;
      }

      await mergeProcessedMatches(parsed.matches);
      collectedIds.add(series.id);
      await saveCollectedSeries(collectedIds);
      processed += 1;
      console.log(`[${index + 1}/${candidates.length}] Collected ${parsed.matches.length} game(s): ${label}`);
      for (const match of parsed.matches) {
        for (const warning of match.warnings) console.warn(`  ${match.id}: ${warning}`);
      }
    } catch (error) {
      if (error instanceof GridNoLicenseError) {
        if (isInternationalSeries(series, config)) {
          noLicenseSeries.set(series.id, {
            tournamentId: series.tournamentId,
            tournamentName: series.tournamentName,
            httpStatus: error.status,
            skippedAt: new Date().toISOString(),
          });
          collectedIds.add(series.id);
          await saveNoLicenseSeries(noLicenseSeries);
          skipped += 1;
          console.warn(`[Skipped - No License] ${label} (HTTP ${error.status})`);
        } else {
          try {
            const state = await fetchSeriesState(series.id, config);
            const parsed = parseSeriesState(state, series);
            if (!parsed.completed) {
              throw new Error(`Series State did not contain a complete draft: ${parsed.reason}`);
            }
            await mergeProcessedMatches(parsed.matches);
            collectedIds.add(series.id);
            await saveCollectedSeries(collectedIds);
            processed += 1;
            console.log(`[GraphQL fallback] Collected ${parsed.matches.length} game(s): ${label}`);
          } catch (fallbackError) {
            failed += 1;
            console.error(
              `[GraphQL fallback failed] ${label} (File Download HTTP ${error.status}): ${fallbackError.message}`,
            );
          }
        }
        continue;
      }
      failed += 1;
      console.error(`[${index + 1}/${candidates.length}] Failed ${label}: ${error.message}`);
    }
  }

  const action = daily ? "Daily sync" : "Backfill";
  console.log(`\n${action} finished: ${processed} series collected, ${skipped} pending, ${failed} failed.`);
  const totalGames = await mergeProcessedMatches([]);
  console.log(`Processed output contains ${totalGames} game(s).`);
  console.log(`Matches: ${PROCESSED_DIR}\\matches.json`);
  console.log(`State: ${COLLECTED_SERIES_PATH}`);
  if (failed) process.exitCode = 1;
}

async function reparse(config) {
  const rawSeries = await listRawSeries();
  const noLicenseSeries = await loadNoLicenseSeries();
  const rawSeriesById = new Map(rawSeries.map(({ series }) => [series.id, series]));
  let removedDomesticNoLicense = false;
  for (const [id] of noLicenseSeries) {
    const series = rawSeriesById.get(id);
    if (series && !isInternationalSeries(series, config)) {
      noLicenseSeries.delete(id);
      removedDomesticNoLicense = true;
    }
  }
  if (removedDomesticNoLicense) await saveNoLicenseSeries(noLicenseSeries);
  const matches = [];
  let parsedSeries = 0;
  let skipped = 0;
  let failed = 0;

  for (const [index, entry] of rawSeries.entries()) {
    const { series, seriesDir } = entry;
    const label = `${series.tournamentName || "Unknown tournament"} / ${series.id}`;
    try {
      let parsed;
      try {
        parsed = await parseSeriesDirectory(seriesDir, series);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }

      if (!parsed?.completed && noLicenseSeries.has(series.id) && isInternationalSeries(series, config)) {
        console.warn(`[Skipped - No License] ${label} (cached HTTP ${noLicenseSeries.get(series.id).httpStatus})`);
        skipped += 1;
        continue;
      }

      if (!parsed?.completed) {
        const primaryState = (series.files || []).find((file) =>
          file.kind === "state" && (file.fileId || file.id) === "state-grid");
        const primaryFileIds = primaryState ? [primaryState.fileId || primaryState.id] : null;
        const downloads = await collectSeriesFiles(series, config, {
          downloadKinds: ["state"],
          downloadFileIds: primaryFileIds,
        });
        if (!downloads.readyStateFiles || downloads.pendingFiles) {
          console.log(`[${index + 1}/${rawSeries.length}] Waiting for State JSON: ${label}`);
          skipped += 1;
          continue;
        }
        parsed = await parseSeriesDirectory(seriesDir, series, { allowMissingFiles: Boolean(primaryFileIds) });
        if (!parsed.completed && primaryFileIds) {
          const allStateFiles = await collectSeriesFiles(series, config, { downloadKinds: ["state"] });
          if (allStateFiles.pendingFiles) {
            console.log(`[${index + 1}/${rawSeries.length}] Waiting for State JSON: ${label}`);
            skipped += 1;
            continue;
          }
          parsed = await parseSeriesDirectory(seriesDir, series);
        }
      }

      if (!parsed.completed) {
        console.log(`[${index + 1}/${rawSeries.length}] Not complete: ${label} (${parsed.reason})`);
        skipped += 1;
        continue;
      }
      matches.push(...parsed.matches);
      parsedSeries += 1;
      console.log(`[${index + 1}/${rawSeries.length}] Reparsed ${parsed.matches.length} game(s): ${label}`);
    } catch (error) {
      if (error instanceof GridNoLicenseError) {
        if (isInternationalSeries(series, config)) {
          noLicenseSeries.set(series.id, {
            tournamentId: series.tournamentId,
            tournamentName: series.tournamentName,
            httpStatus: error.status,
            skippedAt: new Date().toISOString(),
          });
          await saveNoLicenseSeries(noLicenseSeries);
          skipped += 1;
          console.warn(`[Skipped - No License] ${label} (HTTP ${error.status})`);
        } else {
          failed += 1;
          console.error(`[No License - retry on next backfill] ${label} (HTTP ${error.status})`);
        }
        continue;
      }
      failed += 1;
      console.error(`[${index + 1}/${rawSeries.length}] Failed to reparse ${label}: ${error.message}`);
    }
  }

  const totalGames = await mergeProcessedMatches(matches);
  console.log(`\nReparse finished: ${parsedSeries} series, ${matches.length} games parsed, ${skipped} skipped, ${failed} failed.`);
  console.log(`Processed output contains ${totalGames} game(s): ${PROCESSED_DIR}\\matches.json`);
  if (!rawSeries.length) console.warn("No cached raw series metadata was found; matches.json has been initialized.");
  if (failed) process.exitCode = 1;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const commandArgs = new Set(["--backfill", "--daily", "--reparse", "--discover-tournaments", "--verify"]);
  const allowedArgs = new Set(["--help", "-h", ...commandArgs]);
  const unknownArgs = [...args].filter((argument) => !allowedArgs.has(argument));
  if (unknownArgs.length) throw new Error(`Unknown option(s): ${unknownArgs.join(", ")}`);
  if (args.has("--help") || args.has("-h")) {
    usage();
    return;
  }
  if (!args.has("--backfill") && !args.has("--daily")
    && !args.has("--reparse") && !args.has("--discover-tournaments") && !args.has("--verify")) {
    usage();
    process.exitCode = 2;
    return;
  }

  const selectedCommands = [...args].filter((argument) => commandArgs.has(argument));
  if (selectedCommands.length !== 1) {
    throw new Error("Choose exactly one command: --backfill, --daily, --reparse, --discover-tournaments, or --verify.");
  }
  if (args.has("--verify")) {
    await verifyProcessedData();
    return;
  }

  await loadEnvironment();
  if (!process.env.GRID_API_KEY?.trim()) {
    throw new Error("GRID_API_KEY is missing from the environment and repository-root .env.");
  }
  const config = await loadCollectorConfig();

  if (args.has("--discover-tournaments") && !args.has("--backfill") && !args.has("--daily")) {
    const tournaments = await discoverTargetTournaments(config);
    printTournaments(tournaments);
    console.log(`\nSaved ${tournaments.length} tournaments to data/processed/tournaments_2026.json`);
    return;
  }
  if (args.has("--reparse")) {
    await mkdir(PROCESSED_DIR, { recursive: true });
    await mergeProcessedMatches([]);
    await reparse(config);
    return;
  }
  if (args.has("--backfill") || args.has("--daily")) {
    await mkdir(PROCESSED_DIR, { recursive: true });
    await mergeProcessedMatches([]);
    await collectMatches(config, { daily: args.has("--daily") });
  }
}

main().catch((error) => {
  console.error(`GRID collector failed: ${error.message}`);
  process.exitCode = 1;
});
