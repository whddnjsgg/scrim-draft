import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { analyzeProcessedMatches } from "../verify.js";
import { mergeProcessedMatches, parseSeriesDirectory } from "../parser.js";

function makeMatch(overrides = {}) {
  const actions = Array.from({ length: 20 }, (_unused, index) => ({
    sequenceNumber: index + 1,
    kind: index < 6 || (index >= 12 && index < 16) ? "BAN" : "PICK",
    side: index % 2 === 0 ? "BLUE" : "RED",
    id: `Champion${index + 1}`,
    championName: `Champion ${index + 1}`,
  }));
  return {
    id: "series-1-1",
    seriesId: "series-1",
    tournamentId: "tournament-1",
    tournamentName: "LCK 2026",
    tournamentCategory: ["LCK"],
    date: "2026-04-10",
    patchVersion: "26.7",
    gameNumber: 1,
    blueTeamName: "Blue Team",
    redTeamName: "Red Team",
    winnerSide: "BLUE",
    firstPickSide: "RED",
    blueWin: true,
    actions,
    bans: actions.filter((action) => action.kind === "BAN"),
    picks: actions.filter((action) => action.kind === "PICK"),
    ...overrides,
  };
}

test("processed match summary counts series, games, tournaments, and dates", () => {
  const summary = analyzeProcessedMatches([
    makeMatch(),
    makeMatch({ id: "series-1-2", date: "2026-04-11" }),
    makeMatch({ id: "series-2-1", seriesId: "series-2", tournamentName: "Worlds 2026" }),
  ]);
  assert.equal(summary.seriesCount, 2);
  assert.equal(summary.gameCount, 3);
  assert.equal(summary.tournamentStats.length, 2);
  assert.deepEqual(summary.dateRange, { start: "2026-04-10", end: "2026-04-11" });
  assert.deepEqual(summary.draftIssues, []);
  assert.deepEqual(summary.schemaIssues, []);
});

test("processed match verification flags missing draft actions and app fields", () => {
  const summary = analyzeProcessedMatches([
    makeMatch({ actions: [], bans: [], picks: [], blueTeamName: "" }),
  ]);
  assert.equal(summary.draftIssues.length, 1);
  assert.ok(summary.draftIssues[0].issues.some((issue) => issue.includes("expected 20 actions")));
  assert.equal(summary.schemaIssues.length, 1);
  assert.ok(summary.schemaIssues[0].issues[0].includes("blueTeamName"));
});

test("processed matches must be an array", () => {
  assert.throws(() => analyzeProcessedMatches(null), /must be a JSON array/);
});

test("empty processed dataset is marked for verification failure", () => {
  assert.equal(analyzeProcessedMatches([]).emptyDataset, true);
});

test("merging no newly parsed games still creates or preserves the processed file", async (t) => {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "grid-matches-"));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const path = join(temporaryDirectory, "matches.json");

  assert.equal(await mergeProcessedMatches([], path), 0);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), []);
  assert.equal(await mergeProcessedMatches([makeMatch()], path), 1);
  assert.equal(await mergeProcessedMatches([], path), 1);
});

test("reparse can use a cached aggregate State file without other State payloads", async (t) => {
  const seriesDirectory = await mkdtemp(join(tmpdir(), "grid-state-reparse-"));
  t.after(() => rm(seriesDirectory, { recursive: true, force: true }));
  const metadata = {
    id: "series-1",
    tournamentId: "tournament-1",
    tournamentName: "LCK 2026",
    files: [
      { kind: "state", status: "ready", localName: "state-grid.json" },
      { kind: "state", status: "ready", localName: "state-game-1.json" },
    ],
  };
  await writeFile(join(seriesDirectory, "series.json"), JSON.stringify(metadata));
  await writeFile(join(seriesDirectory, "state-grid.json"), JSON.stringify({ seriesState: {} }));

  const parsed = await parseSeriesDirectory(seriesDirectory, metadata, { allowMissingFiles: true });
  assert.equal(parsed.completed, false);
  assert.match(parsed.reason, /did not contain seriesState\.games/);
});
