const assert = require("node:assert/strict");
const test = require("node:test");
const {
  ROSTER_2027,
  normalizePosition,
  opponentPlayerNameForRow,
  playerMatchupOpponentForRow,
  playerMatchupPositionKey,
  playerNameKey,
  rosterPlayersForTeam,
  sortPlayerNames,
} = require("../player-matchup.js");

test("2027 first-team rosters follow lane order and preserve the BRO mid substitute", () => {
  assert.deepEqual(rosterPlayersForTeam("LCK", "KRX"), ["Haetae", "Lucid", "Scout", "Viper", "Duro"]);
  assert.deepEqual(rosterPlayersForTeam("LCK", "BRO"), [
    "Casting", "GIDEON", "Roamer", "SeTab", "Teddy", "Namgung",
  ]);
  assert.equal(Object.keys(ROSTER_2027.LCK).length, 10);
});

test("confirmed CL rosters preserve lane order and leave unconfirmed teams dynamic", () => {
  assert.deepEqual(rosterPlayersForTeam("LCK CL", "T1 CL"), [
    "Guardian", "Painter", "Crow", "Solbon", "Eclipse", "Aether",
  ]);
  assert.deepEqual(rosterPlayersForTeam("LCK CL", "KT CL"), [
    "Sero", "Courage", "SMITE", "Cracker", "FenRir", "Flow",
  ]);
  assert.deepEqual(rosterPlayersForTeam("LCK CL", "HLE CL"), [
    "Panther", "Jackal", "Heru", "Pyeonsik", "Way", "Hailstone",
  ]);
  assert.deepEqual(rosterPlayersForTeam("LCK CL", "DK CL"), []);
  assert.deepEqual(rosterPlayersForTeam("LCK CL", "GEN CL"), []);
});

test("player names are normalized and rostered players sort before other players", () => {
  assert.equal(playerNameKey("  D e f t "), "deft");
  assert.deepEqual(sortPlayerNames(["Aiming", "viper", "Viper", "Zeus"]), ["Zeus", "Viper", "Aiming"]);
  assert.equal(normalizePosition("JGL"), "JUNGLE");
  assert.equal(normalizePosition("JNG"), "JUNGLE");
  assert.equal(normalizePosition("BOT"), "ADC");
  assert.equal(normalizePosition("서폿"), "SUPPORT");
});

test("same-game opponent is joined by match, normalized lane, and opposite side", () => {
  const rows = [
    { league: "LCK", id: "game-2026", position: "bot", player: "Aiming", side: "RED", team: "KT Rolster" },
    { league: "LCK", id: "game-2026", position: "ADC", player: "deokdam", side: "BLUE", team: "DN SOOPers" },
    { league: "LCK", id: "game-2026", position: "TOP", player: "DuDu", side: "BLUE", team: "DN SOOPers" },
    { league: "LCK CL", id: "game-2026", position: "ADC", player: "Different match", side: "BLUE" },
    { league: "LCK", id: "another-game", position: "ADC", player: "Wrong game", side: "BLUE" },
  ];
  const rowsByMatchPosition = new Map();
  rows.forEach((row) => {
    const key = playerMatchupPositionKey(row);
    if (!rowsByMatchPosition.has(key)) rowsByMatchPosition.set(key, []);
    rowsByMatchPosition.get(key).push(row);
  });

  assert.equal(playerMatchupOpponentForRow(rows[0], rowsByMatchPosition).player, "deokdam");
  assert.equal(playerMatchupOpponentForRow(rows[1], rowsByMatchPosition).player, "Aiming");
  assert.equal(playerMatchupOpponentForRow(rows[2], rowsByMatchPosition), null);
});

test("explicit opponent player data remains available as a fallback", () => {
  assert.equal(opponentPlayerNameForRow({ oppPlayer: "Actual Opponent" }), "Actual Opponent");
});
