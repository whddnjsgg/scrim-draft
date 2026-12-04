import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyGridFile,
  isInTargetYear,
  isWithinDailyWindow,
  matchedTournamentCategories,
  requestWithRetry,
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
});

test("daily collection includes only scheduled series in the recent window", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  assert.equal(isWithinDailyWindow({ startTimeScheduled: "2026-06-07T12:00:00Z" }, now, 3), true);
  assert.equal(isWithinDailyWindow({ startTimeScheduled: "2026-06-07T11:59:59Z" }, now, 3), false);
  assert.equal(isWithinDailyWindow({ startTimeScheduled: "2026-06-10T12:00:01Z" }, now, 3), false);
  assert.equal(isWithinDailyWindow({ startTimeScheduled: null }, now, 3), false);
});

test("GRID file classification includes State and GRID/Riot Events files only", () => {
  assert.equal(classifyGridFile({ id: "state-json", fileName: "state.json" }), "state");
  assert.equal(classifyGridFile({ id: "events-riot", fileName: "events_riot.jsonl.zip" }), "events");
  assert.equal(classifyGridFile({ id: "events-grid", fileName: "events_grid.jsonl.zip" }), "events");
  assert.equal(classifyGridFile({ id: "replay-riot", fileName: "replay.rofl" }), null);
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

  const parsed = parseSeriesState({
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
  }, { id: "series-1", tournamentId: "tournament-1", tournamentName: "LCK 2026" });

  assert.equal(parsed.completed, true);
  assert.equal(parsed.matches[0].date, "2026-04-10");
  assert.equal(parsed.matches[0].patchVersion, "26.7");
  assert.equal(parsed.matches[0].winnerSide, "BLUE");
  assert.deepEqual(parsed.matches[0].bans.slice(0, 2).map((action) => action.championName), ["Ahri", "Yasuo"]);
  assert.equal(parsed.matches[0].picks[0].lane, "ADC");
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
