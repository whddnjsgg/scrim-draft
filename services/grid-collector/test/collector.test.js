import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  classifyGridFile,
  downloadFile,
  fetchSeriesState,
  fetchSeriesForTournament,
  gameNumberForGridFile,
  GridNoLicenseError,
  isInTargetYear,
  isInternationalSeries,
  isWithinDailyWindow,
  loadNoLicenseSeries,
  matchedTournamentCategories,
  requestWithRetry,
  saveNoLicenseSeries,
} from "../collector.js";
import { parseSeriesState } from "../parser.js";

const config = {
  pageSize: 50,
  requestDelayMs: 0,
  retry: { maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1000 },
  tournamentIds: [],
  tournamentNameKeywords: {
    "LCK CL": ["LCK Challengers", "LCK CL"],
    LCK: ["LCK"],
    International: ["First Stand", "MSI", "Mid-Season Invitational", "Worlds", "World Championship", "Esports World Cup", "EWC", "WSCI", "World Star Challengers"],
  },
};

test("target discovery filters years and classifies configured names", () => {
  assert.equal(isInTargetYear({ startDate: "2025-12-01", endDate: "2026-01-03" }, 2026), true);
  assert.equal(isInTargetYear({ startDate: "2025-01-01", endDate: "2025-12-31" }, 2026), false);
  assert.deepEqual(matchedTournamentCategories("LCK CL 2026 Spring", config.tournamentNameKeywords), ["LCK CL", "LCK"]);
  assert.deepEqual(matchedTournamentCategories("Mid-Season Invitational 2026", config.tournamentNameKeywords), ["International"]);
  assert.equal(isInternationalSeries({ tournamentName: "LCK CL 2026 Spring" }, config), false);
  assert.equal(isInternationalSeries({ tournamentCategories: ["International"] }, config), true);
});

test("series discovery follows every allSeries cursor page", async (t) => {
  const originalFetch = globalThis.fetch;
  const cursors = [];
  globalThis.fetch = async (_url, init) => {
    const { variables } = JSON.parse(init.body);
    cursors.push(variables.after);
    const page = cursors.length;
    return new Response(JSON.stringify({
      data: {
        allSeries: {
          edges: [{
            node: {
              id: `series-${page}`,
              type: "ESPORTS",
              tournament: { id: "tournament-1", name: "LCK 2026" },
              startTimeScheduled: `2026-01-0${page}T00:00:00Z`,
              teams: [],
            },
          }],
          pageInfo: { endCursor: `cursor-${page}`, hasNextPage: page === 1 },
        },
      },
    }), { headers: { "content-type": "application/json" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const series = await fetchSeriesForTournament({
    id: "tournament-1",
    name: "LCK 2026",
    categories: ["LCK"],
  }, config);

  assert.deepEqual(cursors, [null, "cursor-1"]);
  assert.deepEqual(series.map((item) => item.id), ["series-1", "series-2"]);
});

test("Series State fallback requests game drafts from the dedicated GraphQL endpoint", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.GRID_API_KEY;
  process.env.GRID_API_KEY = "test-key";
  let requestUrl;
  let requestBody;
  globalThis.fetch = async (url, init) => {
    requestUrl = String(url);
    requestBody = JSON.parse(init.body);
    return new Response(JSON.stringify({
      data: {
        seriesState: {
          id: "series-1",
          startedAt: "2026-04-10T10:00:00Z",
          games: [],
        },
      },
    }), { headers: { "content-type": "application/json" } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GRID_API_KEY;
    else process.env.GRID_API_KEY = originalApiKey;
  });

  const state = await fetchSeriesState("series-1", config);

  assert.match(requestUrl, /\/live-data-feed\/series-state\/graphql$/);
  assert.equal(requestBody.variables.seriesId, "series-1");
  assert.match(requestBody.query, /draftActions/);
  assert.equal(state.id, "series-1");
});

test("daily collection includes only scheduled series in the recent window", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  assert.equal(isWithinDailyWindow({ startTimeScheduled: "2026-06-07T12:00:00Z" }, now, 3), true);
  assert.equal(isWithinDailyWindow({ startTimeScheduled: "2026-06-07T11:59:59Z" }, now, 3), false);
  assert.equal(isWithinDailyWindow({ startTimeScheduled: "2026-06-10T12:00:01Z" }, now, 3), false);
  assert.equal(isWithinDailyWindow({ startTimeScheduled: null }, now, 3), false);
});

test("GRID file classification includes State, Events, and replay files", () => {
  assert.equal(classifyGridFile({ id: "replay-riot-game-1", fileName: "replay_riot_123_1.rofl" }), "replay");
  assert.equal(classifyGridFile({ id: "state-json", fileName: "state.json" }), "state");
  assert.equal(classifyGridFile({ id: "events-riot", fileName: "events_riot.jsonl.zip" }), "events");
  assert.equal(classifyGridFile({ id: "events-grid", fileName: "events_grid.jsonl.zip" }), "events");
  assert.equal(classifyGridFile({ id: "replay-riot", fileName: "replay.rofl" }), "replay");
});

test("GRID replay file metadata maps to its game number", () => {
  assert.equal(gameNumberForGridFile({
    id: "replay-riot-game-3",
    fileName: "replay_riot_2883315_3.rofl",
  }, "2883315"), 3);
  assert.equal(gameNumberForGridFile({
    id: "replay-riot",
    fileName: "replay_riot_2883315_2.rofl",
  }, "2883315"), 2);
  assert.equal(gameNumberForGridFile({
    id: "replay-riot",
    fileName: "replay_riot_2883315.rofl",
  }, "2883315"), null);
});

test("completed State JSON produces ordered draft actions and pick positions", () => {
  const draftActions = Array.from({ length: 20 }, (_unused, index) => {
    const sequenceNumber = index + 1;
    const kind = index < 6 || (index >= 12 && index < 16) ? "BAN" : "PICK";
    const champion = `Champion${sequenceNumber}`;
    return {
      sequenceNumber,
      type: kind,
      drafter: { id: index % 2 === 0 ? "blue" : "red" },
      draftable: { id: champion, name: champion },
    };
  });
  draftActions[0].draftable = { id: "Ahri", name: "Ahri" };
  draftActions[1].draftable = { id: "Yasuo", name: "Yasuo" };
  draftActions[6].draftable = { id: "MissFortune", name: "Miss Fortune" };

  const state = {
    seriesState: {
      games: [{
        sequenceNumber: 1,
        startedAt: "2026-04-10T10:00:00Z",
        titleVersion: "26.7",
        teams: [
          { id: "blue", name: "Blue Team", side: "BLUE", won: true, players: [{ character: { name: "Miss Fortune" }, role: "BOTTOM" }] },
          { id: "red", name: "Red Team", side: "RED", won: false, players: [] },
        ],
        draftActions,
      }],
    },
  };
  const metadata = {
    id: "series-1",
    tournamentId: "tournament-1",
    tournamentName: "LCK 2026",
    files: [{
      fileId: "replay-riot-game-1",
      fileName: "replay_riot_series-1_1.rofl",
      seriesId: "series-1",
      gameNumber: 1,
      kind: "replay",
      status: "ready",
    }],
  };
  const parsed = parseSeriesState(state, metadata);
  const fallbackParsed = parseSeriesState(state, {
    id: "series-1",
    tournamentId: "tournament-1",
    tournamentName: "LCK 2026",
  });

  assert.equal(parsed.completed, true);
  assert.equal(fallbackParsed.completed, true);
  assert.equal(fallbackParsed.matches[0].replayFile, null);
  assert.equal(parsed.matches[0].date, "2026-04-10");
  assert.equal(parsed.matches[0].patchVersion, "26.7");
  assert.equal(parsed.matches[0].winnerSide, "BLUE");
  assert.deepEqual(parsed.matches[0].bans.slice(0, 2).map((action) => action.championName), ["Ahri", "Yasuo"]);
  assert.equal(parsed.matches[0].picks[0].lane, "ADC");
  assert.deepEqual(parsed.matches[0].replayFile, {
    fileId: "replay-riot-game-1",
    fileName: "replay_riot_series-1_1.rofl",
    seriesId: "series-1",
    gameNumber: 1,
  });
});

test("series without a final winner are not marked completed", () => {
  const parsed = parseSeriesState({
    games: [{
      sequenceNumber: 1,
      teams: [
        { id: "blue", name: "Blue", side: "BLUE", won: false },
        { id: "red", name: "Red", side: "RED", won: false },
      ],
      draftActions: [],
    }],
  }, { id: "series-2" });
  assert.equal(parsed.completed, false);
  assert.deepEqual(parsed.matches, []);
});

test("429 responses use Retry-After before retrying", async () => {
  const delays = [];
  let calls = 0;
  const response = await requestWithRetry(
    "https://api.grid.gg/central-data/graphql",
    { method: "GET", headers: {} },
    config,
    {
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) return new Response("", { status: 429, headers: { "Retry-After": "0.5" } });
        return new Response("ok", { status: 200 });
      },
      sleepFn: async (milliseconds) => delays.push(milliseconds),
      random: () => 0.5,
    },
  );
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(delays, [500]);
});

test("401 and 403 responses fail immediately without request retries", async () => {
  for (const status of [401, 403]) {
    let calls = 0;
    await assert.rejects(
      requestWithRetry("https://api.grid.gg/test", { method: "GET", headers: {} }, config, {
        fetchImpl: async () => {
          calls += 1;
          return new Response("", { status });
        },
        sleepFn: async () => assert.fail("License errors must not retry."),
      }),
      (error) => error instanceof GridNoLicenseError && error.status === status,
    );
    assert.equal(calls, 1);
  }
});

test("file download wrapper does not retry license errors", async (t) => {
  const originalFetch = globalThis.fetch;
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "grid-no-license-"));
  t.after(async () => {
    globalThis.fetch = originalFetch;
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  for (const status of [401, 403]) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response("", { status });
    };
    const destination = join(temporaryDirectory, `replay-${status}.bin`);
    await assert.rejects(
      downloadFile("https://api.grid.gg/file-download/test", destination, config),
      (error) => error instanceof GridNoLicenseError && error.status === status,
    );
    assert.equal(calls, 1);
    await assert.rejects(stat(destination), { code: "ENOENT" });
  }
});

test("no-license series state persists and reloads by series ID", async (t) => {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "grid-no-license-state-"));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const path = join(temporaryDirectory, "no_license_series.json");
  const entries = new Map([["series-403", {
    tournamentId: "tournament-1",
    tournamentName: "Licensed Event",
    httpStatus: 403,
    skippedAt: "2026-12-04T00:00:00.000Z",
  }]]);
  await saveNoLicenseSeries(entries, path);
  const loaded = await loadNoLicenseSeries(path);
  assert.deepEqual(loaded.get("series-403"), {
    ...entries.get("series-403"),
    seriesId: "series-403",
  });
});
