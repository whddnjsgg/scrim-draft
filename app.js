const STORAGE_KEY = "scrimlab-draft-v1";
const AUTH_USER_STORAGE_KEY = "scrimlab-auth-user-v1";
const GRID_SYNC_LAST_UPDATED_KEY = "scrimlab-grid-sync-last-updated-v1";
const GRID_SYNC_LAST_SCHEDULED_DAY_KEY = "scrimlab-grid-sync-last-scheduled-day-v1";
const GRID_SYNC_SCHEDULE_TARGET_KEY = "scrimlab-grid-sync-schedule-target-v1";
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const LANES = [
  { id: "TOP", label: "탑", mark: "T" },
  { id: "JUNGLE", label: "정글", mark: "J" },
  { id: "MID", label: "미드", mark: "M" },
  { id: "ADC", label: "원딜", mark: "A" },
  { id: "SUPPORT", label: "서폿", mark: "S" },
];
const ROSTER_2027 = window.PlayerMatchup.ROSTER_2027;
const POOL = {
  TOP: ["Aatrox", "Ambessa", "Camille", "Gnar", "Gragas", "Gwen", "Jax", "Kennen", "KSante", "Malphite", "Ornn", "Poppy", "Renekton", "Rumble", "Sion", "Aurora", "Yone", "Zac"],
  JUNGLE: ["Belveth", "Briar", "Elise", "Graves", "JarvanIV", "Karthus", "Kindred", "LeeSin", "Nidalee", "Nocturne", "Sejuani", "Vi", "Viego", "MonkeyKing", "XinZhao", "Zac", "Ivern", "Skarner"],
  MID: ["Ahri", "Akali", "Akshan", "Annie", "Aurora", "Azir", "Cassiopeia", "Hwei", "Leblanc", "Lissandra", "Orianna", "Ryze", "Sylas", "Syndra", "Taliyah", "Viktor", "Yone", "Zoe"],
  ADC: ["Aphelios", "Ashe", "Caitlyn", "Draven", "Ezreal", "Jhin", "Jinx", "Kaisa", "Kalista", "KogMaw", "Lucian", "MissFortune", "Samira", "Sivir", "Smolder", "Tristana", "Twitch", "Varus", "Xayah", "Zeri"],
  SUPPORT: ["Alistar", "Bard", "Braum", "Janna", "Leona", "Lulu", "Milio", "Nami", "Nautilus", "Rakan", "Renata", "Rell", "Senna", "Seraphine", "Soraka", "TahmKench", "Thresh", "Yuumi", "Poppy", "Rumble"],
};
const OP_CHAMPIONS = [];
const POOL_LANE_IDS = [...LANES.map(({ id }) => id), "OP"];
const TEXT_CHAMPION_CATEGORIES = [...LANES, { id: "OP", label: "OP", mark: "OP" }];
const CHAMPION_POOL_LEAGUES = ["LCK", "LCK CL"];

const CHAMPION_ID_ALIASES = { wukong: "monkeyking", nunuandwillump: "nunu", renataglasc: "renata" };
function getScrimDateKey(date = new Date()) {
  return new Date(date.getTime() + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function nextScrimDateBoundary(date = new Date()) {
  const nextUtcDay = date.getUTCHours() >= 20 ? 1 : 0;
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + nextUtcDay, 20);
}

const DRAFT_SEQUENCE = [
  ...["FIRST", "SECOND", "FIRST", "SECOND", "FIRST", "SECOND"].map((team) => ({ kind: "BAN", team })),
  ...["FIRST", "SECOND", "SECOND", "FIRST", "FIRST", "SECOND"].map((team) => ({ kind: "PICK", team })),
  ...["SECOND", "FIRST", "SECOND", "FIRST"].map((team) => ({ kind: "BAN", team })),
  ...["SECOND", "FIRST", "FIRST", "SECOND"].map((team) => ({ kind: "PICK", team })),
];

const DEFAULT_STATE = {
  date: getScrimDateKey(),
  lastScrimDateKey: "",
  patchVersion: "",
  ourTeam: "KRX",
  opponentTeam: "",
  matchOpponentTeams: {},
  blueTeam: "미정",
  firstPick: "미정",
  matchType: "스크림",
  league: "",
  leagueMode: "LCK",
  notes: "",
  result: "미정",
  gameNumber: 1,
  seriesId: "",
  editingScrimIds: {},
  activeLane: "ALL",
  search: "",
  records: [],
  historyUndo: [],
  seriesUsed: {},
  gameDrafts: {},
  gameDraftHistory: {},
  gamePatches: {},
  gameMetadata: {},
  actionHistory: [],
  gameResults: {},
  pools: null,
  temporaryChampions: [],
  teamRosters: {},
  leagueDrafts: {},
  actions: Array(20).fill(null),
};

let state = { ...DEFAULT_STATE };
let championList = [];
let championVersion = "";
let championListViewMode = "CARDS";
let authenticatedUser = null;
let registeredTeamRosters = {};
let teamRostersLoaded = false;
let sharedRecordsMode = "pending";
let sharedRecordsRefresh = null;
let gridPublishedSyncTimestamp = null;
let scrimRolloverTimerId = null;
let sharedRecordsFetchedAt = 0;
let sharedRecordsRetryAfter = 0;
let sharedRecordWriteQueue = Promise.resolve();
let legacyRecordsToMigrate = [];
const SHARED_RECORDS_CACHE_TTL = 60_000;
const SHARED_RECORDS_QUOTA_ERROR_CODE = "SHEETS_QUOTA_EXCEEDED";
const SHARED_RECORDS_QUOTA_ERROR_MESSAGE = "요청이 일시적으로 몰려 데이터를 불러오지 못했습니다. 약 1분 후 다시 시도해 주세요.";
let selectedSlotIndex = null;
let noBanEnterTimerId = null;
let noBanEnterStep = null;
let draftHistoryFilter = "ALL";
let draftHistorySourceFilter = "ALL";
let draftHistoryVisibleCount = 60;
let draftHistoryGameOneOnly = false;
let draftHistoryPickFilter = "ALL";
let lckcArchiveRecords = null;
let gridArchiveMatches = [];
let gridScrimArchiveMatches = [];
let gridSyncTimerId = null;
let gridSyncRequestPromise = null;
let gridScheduledSyncPromise = null;
let statsLeagues = null;
let selectedAnalysisPatches = new Set();
let isCustomPatchSelection = false;
let lastKnownLatestPatch = "";
let statsOtherPatchesOpen = false;
let statsActiveView = "draft";
const KRX_CL_SCRIM_LEAGUE = "LCK CL 스크림";
const LCK_SCRIM_LEAGUE = "LCK 스크림";
const ANALYSIS_LEAGUE_FILTERS = [
  { value: "LCK", label: "LCK" },
  { value: LCK_SCRIM_LEAGUE, label: "LCK 스크림" },
  { value: "LCK CL", label: "LCK CL" },
  { value: KRX_CL_SCRIM_LEAGUE, label: "LCK CL 스크림" },
  { value: "LPL", label: "LPL" },
  { value: "INTERNATIONAL", label: "국제대회" },
];
function analysisLeagueLabel(value) {
  return ANALYSIS_LEAGUE_FILTERS.find((filter) => filter.value === value)?.label || value;
}

function analysisLeagueFiltersForMode(leagueMode = state.leagueMode) {
  return ANALYSIS_LEAGUE_FILTERS.filter(({ value }) => (
    value !== KRX_CL_SCRIM_LEAGUE || leagueMode === "LCK CL"
  ));
}
const INCLUDE_INTERNATIONAL_QUALIFIERS = false;
const ALLOWED_INTERNATIONAL_TOURNAMENTS = [
  { league: "Worlds", displayName: "World Championship", tier: "T1", order: 0, aliases: ["worlds", "wlds"], patterns: [/\bworld championship\b/, /월드 챔피언십/, /월즈/] },
  { league: "MSI", displayName: "Mid-Season Invitational", tier: "T1", order: 1, aliases: ["msi"], patterns: [/\bmid season invitational\b/, /미드 시즌 인비테이셔널/] },
  { league: "FST", displayName: "First Stand Tournament", tier: "T1", order: 2, minYear: 2025, aliases: ["fst"], patterns: [/\bfirst stand\b/, /퍼스트 스탠드/] },
  { league: "EWC", displayName: "Esports World Cup", tier: "T1", order: 3, aliases: ["ewc"], patterns: [/\besports world cup\b/, /e 스포츠 월드컵/] },
  { league: "DCGI", displayName: "Demacia Cup Global Invitational", tier: "T1", order: 4, minYear: 2026, aliases: ["dcgi"], patterns: [/\bdemacia cup global invitational\b/] },
  { league: "ASI", displayName: "Asia Invitational", tier: "T1", order: 5, minYear: 2025, maxYear: 2025, aliases: ["asi"], patterns: [/\basia invitational\b/, /아시아 인비테이셔널/] },
  { league: "WSCI", displayName: "World Star Challengers Invitational", tier: "T2", order: 6, minYear: 2026, aliases: ["wsci"], patterns: [/\bworld star challengers(?: invitational)?\b/] },
  { league: "AM", displayName: "Asia Masters", tier: "T2", order: 7, minYear: 2025, aliases: ["am"], patterns: [/\basia masters\b/, /아시아 마스터즈/] },
  { league: "ASCI", displayName: "Asia Star Challengers Invitational", tier: "T2", order: 8, minYear: 2022, maxYear: 2024, aliases: ["asci"], patterns: [/\basia star challengers invitational\b/] },
];
const LEAGUE_TEAM_DIRECTORY = {
  LCK: [
    { code: "KRX", official: "Kiwoom DRX", aliases: ["DRX"] },
    { code: "T1", official: "T1", aliases: [] },
    { code: "GEN", official: "Gen.G", aliases: [] },
    { code: "HLE", official: "Hanwha Life Esports", aliases: [] },
    { code: "DK", official: "Dplus Kia", aliases: [] },
    { code: "KT", official: "KT Rolster", aliases: [] },
    { code: "BRO", official: "HANJIN BRION", aliases: [] },
    { code: "NS", official: "Nongshim RedForce", aliases: [] },
    { code: "BFX", official: "BNK FEARX", aliases: [] },
    { code: "DNS", official: "DN SOOPers", aliases: [] },
  ],
  "LCK CL": [
    { code: "BFX CL", official: "BNK FEARX Youth", aliases: ["BNK FEARX Challengers"] },
    { code: "DNS CL", official: "DN SOOPers Challengers", aliases: [] },
    { code: "DK CL", official: "Dplus Kia Challengers", aliases: [] },
    { code: "GEN CL", official: "Gen.G Global Academy", aliases: [] },
    { code: "BRO CL", official: "HANJIN BRION Challengers", aliases: [] },
    { code: "HLE CL", official: "Hanwha Life Esports Challengers", aliases: [] },
    { code: "KRX CL", official: "Kiwoom DRX Challengers", aliases: [] },
    { code: "KT CL", official: "KT Rolster Challengers", aliases: [] },
    { code: "NS CL", official: "Nongshim Esports Academy", aliases: [] },
    { code: "T1 CL", official: "T1 Esports Academy", aliases: [] },
  ],
};
const DEFAULT_TEAM_BY_LEAGUE = { LCK: "KRX", "LCK CL": "KRX CL" };
const POSITION_MARK_URLS = {
  JUNGLE: "./assets/position-jungle.png",
  TOP: "./assets/position-top.png",
  MID: "./assets/position-mid.png",
  ADC: "./assets/position-adc.png",
  SUPPORT: "./assets/position-support.png",
};
const LEAGUE_DRAFT_STATE_FIELDS = [
  "date", "patchVersion", "ourTeam", "opponentTeam", "matchOpponentTeams", "blueTeam", "notes",
  "firstPick", "matchType", "league", "result", "gameNumber", "seriesId", "editingScrimIds", "seriesUsed",
  "gameDrafts", "gameDraftHistory", "gamePatches", "gameMetadata", "actionHistory",
  "gameResults", "actions",
];
let championRateLeagues = null;
let championRateOtherPatchesOpen = false;
let championRatePickFilter = "ALL";
let championRateMatchupPickFilter = "ALL";
let championRateActiveMode = "MATCHUP";
let championRateSelectedChampionId = "";
let championRateSelectedLane = "";
let championRateMultiMatchupRows = [];
const championRateMultiMatchupSelections = {
  A: Object.fromEntries(LANES.map(({ id }) => [id, ""])),
  B: Object.fromEntries(LANES.map(({ id }) => [id, ""])),
};
let playerMatchupPickFilter = "ALL";
let playerMatchupNames = [];
let playerMatchupPlayersByTeam = new Map();
let playerMatchupActiveInput = "";
let playerMatchupSuggestionsOpen = false;
let playerMatchupSuggestionIndex = -1;
let playerMatchupSelectedTeam = "";
let playerMatchupIncludeScrims = false;
const PLAYER_MATCHUP_TEAM_GROUPS = ["LCK", "LCK CL"].map((league) => ({
  label: league,
  teams: [...LEAGUE_TEAM_DIRECTORY[league]]
    .sort((left, right) => {
      const rosterOrder = Object.keys(ROSTER_2027[league] || {});
      const leftIndex = rosterOrder.indexOf(left.code);
      const rightIndex = rosterOrder.indexOf(right.code);
      if (leftIndex >= 0 || rightIndex >= 0) {
        if (leftIndex < 0) return 1;
        if (rightIndex < 0) return -1;
        return leftIndex - rightIndex;
      }
      return 0;
    })
    .map((team) => ({
      code: team.code,
      label: league === "LCK CL" && team.code === "T1 CL"
        ? "T1A"
        : league === "LCK CL" && team.code === "BFX CL"
          ? "BFX Y"
          : team.code,
      league,
      teamNames: [team.code, team.official, ...team.aliases],
    })),
}));
const playerMatchupExpanded = {
  playerOne: false,
  playerTwo: false,
  playerOneVsTwo: false,
  playerTwoVsOne: false,
};
let toastTimer = 0;
let centerPopupReturnFocus = null;

function $(id) {
  return document.getElementById(id);
}

function playerMatchupTeamKey(teamName) {
  return String(teamName || "").toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
}

function rawTeamNameKey(teamName) {
  return String(teamName || "").toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
}

function teamDirectoryEntry(teamName, leagueMode = state.leagueMode) {
  const key = rawTeamNameKey(teamName);
  return (LEAGUE_TEAM_DIRECTORY[leagueMode] || []).find((team) => (
    [team.code, team.official, ...team.aliases].some((name) => rawTeamNameKey(name) === key)
  )) || null;
}

function teamCodeForName(teamName, leagueMode = state.leagueMode) {
  return teamDirectoryEntry(teamName, leagueMode)?.code || String(teamName || "").trim();
}

function displayTeamName(teamName, leagueMode) {
  return teamDirectoryEntry(teamName, leagueMode)?.code || String(teamName || "");
}

function captureLeagueDraft() {
  const snapshot = {};
  LEAGUE_DRAFT_STATE_FIELDS.forEach((field) => {
    snapshot[field] = JSON.parse(JSON.stringify(state[field]));
  });
  state.leagueDrafts = { ...state.leagueDrafts, [state.leagueMode]: snapshot };
}

function restoreLeagueDraft(leagueMode) {
  const snapshot = state.leagueDrafts?.[leagueMode];
  if (snapshot && typeof snapshot === "object") {
    Object.assign(state, JSON.parse(JSON.stringify(snapshot)));
    state.notes = typeof state.notes === "string" ? state.notes : "";
    state.editingScrimIds = state.editingScrimIds && typeof state.editingScrimIds === "object" && !Array.isArray(state.editingScrimIds)
      ? state.editingScrimIds
      : {};
    const remainingDrafts = { ...state.leagueDrafts };
    delete remainingDrafts[leagueMode];
    state.leagueDrafts = remainingDrafts;
    return;
  }
  Object.assign(state, {
    date: getScrimDateKey(),
    patchVersion: "",
    ourTeam: DEFAULT_TEAM_BY_LEAGUE[leagueMode],
    opponentTeam: "",
    matchOpponentTeams: {},
    blueTeam: "미정",
    notes: "",
    firstPick: "미정",
    matchType: "스크림",
    league: scrimLeagueForTier(leagueMode),
    result: "미정",
    gameNumber: 1,
    seriesId: "",
    editingScrimIds: {},
    seriesUsed: {},
    gameDrafts: {},
    gameDraftHistory: {},
    gamePatches: {},
    gameMetadata: { "1": { blueTeam: "미정", firstPick: "미정", result: "미정" } },
    actionHistory: [],
    gameResults: {},
    actions: Array(20).fill(null),
  });
}

function leagueModeForRecord(record) {
  if (record?.leagueTier === "LCK" || record?.leagueTier === "LCK CL") return record.leagueTier;
  if (record?.league === "LCK" || record?.league === LCK_SCRIM_LEAGUE) return "LCK";
  if (record?.league === "LCK CL" || record?.league === KRX_CL_SCRIM_LEAGUE || record?.league === "KRX CL 스크림") return "LCK CL";
  if (["OE", "LCKC", "GRID"].includes(record?.source)) return "";
  return "LCK CL";
}

function recordMatchesLeagueMode(record, leagueMode = state.leagueMode) {
  return leagueModeForRecord(record) === leagueMode;
}

function scrimLeagueForTier(leagueMode) {
  return leagueMode === "LCK" ? LCK_SCRIM_LEAGUE : KRX_CL_SCRIM_LEAGUE;
}

function teamRosterKey(teamName, lane, leagueMode = state.leagueMode) {
  return `${leagueMode}|${rawTeamNameKey(teamCodeForName(teamName, leagueMode))}|${lane}`;
}

function registeredTeamRosterKey(teamName, leagueMode = state.leagueMode) {
  const prefix = `${leagueMode}|`;
  const rawNameKey = rawTeamNameKey(teamName);
  const teamCodeKey = rawTeamNameKey(teamCodeForName(teamName, leagueMode));
  const exactKey = [...new Set([teamCodeKey, rawNameKey])]
    .map((key) => `${prefix}${key}`)
    .find((key) => Object.prototype.hasOwnProperty.call(registeredTeamRosters, key));
  if (exactKey) return exactKey;
  const matchingEntry = Object.entries(registeredTeamRosters).find(([key, roster]) => {
    if (!key.startsWith(prefix)) return false;
    const storedTeam = typeof roster?.team === "string" && roster.team.trim()
      ? roster.team
      : key.slice(prefix.length);
    const storedNameKey = rawTeamNameKey(storedTeam);
    const storedCodeKey = rawTeamNameKey(teamCodeForName(storedTeam, leagueMode));
    return storedNameKey === rawNameKey
      || storedNameKey === teamCodeKey
      || storedCodeKey === teamCodeKey;
  });
  return matchingEntry?.[0] || `${prefix}${teamCodeKey}`;
}

function registeredTeamRosterFor(teamName, leagueMode = state.leagueMode) {
  const roster = registeredTeamRosters[registeredTeamRosterKey(teamName, leagueMode)];
  return roster && typeof roster === "object" && !Array.isArray(roster) ? roster : null;
}

function registeredPlayersForTeamLane(teamName, lane, leagueMode = state.leagueMode) {
  const players = registeredTeamRosterFor(teamName, leagueMode)?.[lane];
  return Array.isArray(players) ? players.filter((player) => typeof player === "string" && player.trim()).map((player) => player.trim()) : [];
}

function playerForTeamLane(teamName, lane, leagueMode = state.leagueMode) {
  const custom = state.teamRosters?.[teamRosterKey(teamName, lane, leagueMode)];
  return typeof custom === "string" && custom.trim()
    ? custom.trim()
    : registeredPlayersForTeamLane(teamName, lane, leagueMode)[0] || "";
}

function reconcileTeamRosterSelections() {
  let changed = false;
  Object.entries(state.teamRosters || {}).forEach(([key, player]) => {
    const [leagueMode, teamName, lane] = key.split("|");
    if (!["LCK", "LCK CL"].includes(leagueMode) || !LANES.some((entry) => entry.id === lane)) return;
    if (!registeredTeamRosterFor(teamName, leagueMode)) return;
    if (registeredPlayersForTeamLane(teamName, lane, leagueMode).includes(player)) return;
    delete state.teamRosters[key];
    changed = true;
  });
  if (changed) persistState();
}

function playerMatchupPlayersForTeam(teamCode) {
  const team = PLAYER_MATCHUP_TEAM_GROUPS.flatMap((group) => group.teams)
    .find((entry) => entry.code === teamCode);
  if (!team) return [];
  const rosterPlayers = rosterPlayersForTeam(team);
  if (rosterPlayers.length) return rosterPlayers;
  return [...new Set(team.teamNames.flatMap((name) => (
    [...(playerMatchupPlayersByTeam.get(playerMatchupTeamKey(name)) || [])]
  )))].sort((a, b) => a.localeCompare(b, "ko"));
}

function renderPlayerMatchupSuggestions() {
  ["player-matchup-player-one", "player-matchup-player-two"].forEach((inputId) => {
    const input = $(inputId);
    const list = $(`${inputId}-options`);
    const active = playerMatchupSuggestionsOpen && playerMatchupActiveInput === inputId;
    list.replaceChildren();
    input.setAttribute("aria-expanded", String(active));
    input.removeAttribute("aria-activedescendant");
    if (!active) {
      list.hidden = true;
      return;
    }

    PLAYER_MATCHUP_TEAM_GROUPS.forEach(({ label, teams }) => {
      const group = document.createElement("section");
      group.className = "player-matchup-team-group";
      const heading = document.createElement("span");
      heading.className = "player-matchup-team-heading";
      heading.textContent = label;
      const buttons = document.createElement("div");
      buttons.className = "player-matchup-team-buttons";
      teams.forEach(({ code, label: teamLabel }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "player-matchup-team-button";
        button.textContent = teamLabel;
        button.setAttribute("aria-pressed", String(playerMatchupSelectedTeam === code));
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => {
          playerMatchupSelectedTeam = code;
          playerMatchupSuggestionIndex = -1;
          input.value = "";
          renderPlayerMatchups();
        });
        buttons.appendChild(button);
      });
      group.append(heading, buttons);
      list.appendChild(group);
    });
    const otherGroup = document.createElement("section");
    otherGroup.className = "player-matchup-team-group";
    const otherButton = document.createElement("button");
    otherButton.type = "button";
    otherButton.className = "player-matchup-team-button";
    otherButton.textContent = "기타 / FA / 미소속";
    otherButton.setAttribute("aria-pressed", String(playerMatchupSelectedTeam === "OTHER"));
    otherButton.addEventListener("mousedown", (event) => event.preventDefault());
    otherButton.addEventListener("click", () => {
      playerMatchupSelectedTeam = "OTHER";
      playerMatchupSuggestionIndex = -1;
      input.value = "";
      renderPlayerMatchups();
    });
    otherGroup.appendChild(otherButton);
    list.appendChild(otherGroup);

    const query = input.value.trim().toLocaleLowerCase("ko");
    const rosteredPlayerKeys = allRosterPlayerKeys();
    const sourceNames = playerMatchupSelectedTeam === "OTHER"
      ? playerMatchupNames.filter((name) => !rosteredPlayerKeys.has(playerNameKey(name)))
      : playerMatchupSelectedTeam
        ? playerMatchupPlayersForTeam(playerMatchupSelectedTeam)
      : query ? playerMatchupNames : [];
    const filteredNames = sourceNames
      .filter((name) => !query || playerNameKey(name).includes(playerNameKey(query)));
    const choices = playerMatchupSelectedTeam ? filteredNames : filteredNames.slice(0, 10);
    const options = document.createElement("div");
    options.className = "player-matchup-player-options";
    options.setAttribute("role", "listbox");
    if (choices.length) {
      choices.forEach((name, index) => {
        const option = document.createElement("button");
        option.id = `${inputId}-option-${index}`;
        option.type = "button";
        option.className = "player-matchup-suggestion";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(index === playerMatchupSuggestionIndex));
        option.tabIndex = -1;
        option.dataset.playerMatchupName = name;
        option.textContent = name;
        option.addEventListener("mousedown", (event) => event.preventDefault());
        option.addEventListener("click", () => {
          input.value = name;
          playerMatchupSelectedTeam = "";
          playerMatchupSuggestionsOpen = false;
          playerMatchupSuggestionIndex = -1;
          renderPlayerMatchups();
        });
        options.appendChild(option);
      });
      if (playerMatchupSuggestionIndex >= choices.length) playerMatchupSuggestionIndex = choices.length - 1;
      const selectedOption = options.children[playerMatchupSuggestionIndex];
      if (selectedOption?.id) input.setAttribute("aria-activedescendant", selectedOption.id);
    } else if (playerMatchupSelectedTeam) {
      const empty = document.createElement("span");
      empty.className = "player-matchup-suggestions-empty";
      empty.textContent = "해당 팀의 선수 데이터가 없습니다.";
      options.appendChild(empty);
    } else if (query) {
      const empty = document.createElement("span");
      empty.className = "player-matchup-suggestions-empty";
      empty.textContent = "검색 결과가 없습니다.";
      options.appendChild(empty);
    } else {
      const hint = document.createElement("span");
      hint.className = "player-matchup-suggestions-empty";
      hint.textContent = "팀을 선택하거나 선수 이름을 검색하세요.";
      options.appendChild(hint);
    }
    list.appendChild(options);
    list.hidden = false;
  });
}

function handlePlayerMatchupInputKeydown(event) {
  const input = event.currentTarget;
  if (event.key === "Escape" && playerMatchupSuggestionsOpen) {
    playerMatchupSuggestionsOpen = false;
    playerMatchupSuggestionIndex = -1;
    renderPlayerMatchupSuggestions();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    playerMatchupActiveInput = input.id;
    playerMatchupSuggestionsOpen = true;
    renderPlayerMatchupSuggestions();
    const choices = $(`${input.id}-options`).querySelectorAll("[data-player-matchup-name]");
    if (!choices.length) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = playerMatchupSuggestionIndex + step;
    playerMatchupSuggestionIndex = next < 0 ? choices.length - 1 : next >= choices.length ? 0 : next;
    renderPlayerMatchupSuggestions();
    return;
  }
  if (event.key === "Enter" && playerMatchupSuggestionsOpen && playerMatchupSuggestionIndex >= 0) {
    const option = $(`${input.id}-options`).querySelectorAll("[data-player-matchup-name]")[playerMatchupSuggestionIndex];
    if (option) {
      event.preventDefault();
      option.click();
    }
  }
}

function closePlayerMatchupSuggestions() {
  playerMatchupActiveInput = "";
  playerMatchupSuggestionsOpen = false;
  playerMatchupSuggestionIndex = -1;
  playerMatchupSelectedTeam = "";
  renderPlayerMatchupSuggestions();
}

function linkedPatchGames(gameNumber) {
  if (gameNumber >= 1 && gameNumber <= 3) return [1, 2, 3];
  if (gameNumber >= 4 && gameNumber <= 6) return [4, 5, 6];
  return [gameNumber];
}

function matchStartGame(gameNumber) {
  return Math.floor((gameNumber - 1) / 3) * 3 + 1;
}

function isMatchOpeningGame(gameNumber) {
  const number = Number(gameNumber) || 1;
  return matchStartGame(number) === number;
}

function normalizePoolGroup(value) {
  const pools = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return pools;
  POOL_LANE_IDS.forEach((laneId) => {
    if (Array.isArray(value[laneId])) {
      pools[laneId] = [...new Set(value[laneId].filter((id) => typeof id === "string" && id.trim()))];
    }
  });
  return pools;
}

function normalizeSavedPools(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const isLeagueScoped = CHAMPION_POOL_LEAGUES.some((league) => (
    value[league] && typeof value[league] === "object" && !Array.isArray(value[league])
  ));
  if (!isLeagueScoped) {
    const legacyPools = normalizePoolGroup(value);
    return Object.fromEntries(CHAMPION_POOL_LEAGUES.map((league) => [league, { ...legacyPools }]));
  }
  return Object.fromEntries(CHAMPION_POOL_LEAGUES.map((league) => [
    league,
    normalizePoolGroup(value[league]),
  ]));
}

function normalizeTemporaryChampions(value) {
  if (!Array.isArray(value)) return [];
  const ids = new Set();
  const names = new Set();
  return value.flatMap((entry) => {
    if (typeof entry?.id !== "string" || !/^custom-[a-z0-9-]+$/i.test(entry.id)
      || typeof entry.name !== "string") return [];
    const id = entry.id.trim();
    const name = entry.name.trim();
    const nameKey = name.toLocaleLowerCase("ko");
    if (!name || name.length > 32 || ids.has(id) || names.has(nameKey)) return [];
    ids.add(id);
    names.add(nameKey);
    return [{ id, name }];
  });
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") {
      legacyRecordsToMigrate = [];
      return;
    }
    const gameNumber = Number.isInteger(saved.gameNumber) && saved.gameNumber > 0
      ? saved.gameNumber
      : DEFAULT_STATE.gameNumber;
    const matchOpponentTeams = {};
    if (saved.matchOpponentTeams && typeof saved.matchOpponentTeams === "object" && !Array.isArray(saved.matchOpponentTeams)) {
      Object.entries(saved.matchOpponentTeams).forEach(([game, team]) => {
        if (/^\d+$/.test(game) && typeof team === "string") matchOpponentTeams[game] = team;
      });
    }
    const currentMatchKey = String(matchStartGame(gameNumber));
    const savedOpponentTeam = typeof saved.opponentTeam === "string" ? saved.opponentTeam : "";
    if (!Object.prototype.hasOwnProperty.call(matchOpponentTeams, currentMatchKey)) {
      matchOpponentTeams[currentMatchKey] = savedOpponentTeam;
    }
    const gameMetadata = {};
    if (saved.gameMetadata && typeof saved.gameMetadata === "object" && !Array.isArray(saved.gameMetadata)) {
      Object.entries(saved.gameMetadata).forEach(([game, metadata]) => {
        if (/^\d+$/.test(game) && metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
          gameMetadata[game] = normalizeGameMetadata(metadata);
        }
      });
    }
    const gamePatches = {};
    if (saved.gamePatches && typeof saved.gamePatches === "object" && !Array.isArray(saved.gamePatches)) {
      Object.entries(saved.gamePatches).forEach(([game, patch]) => {
        if (/^\d+$/.test(game) && typeof patch === "string") gamePatches[game] = patch;
      });
    } else if (typeof saved.patchVersion === "string") {
      linkedPatchGames(gameNumber).forEach((game) => {
        gamePatches[String(game)] = saved.patchVersion;
      });
    }
    if (!Object.prototype.hasOwnProperty.call(gamePatches, String(gameNumber))) {
      gamePatches[String(gameNumber)] = typeof saved.patchVersion === "string" ? saved.patchVersion : "";
    }
    const teamRosters = {};
    if (saved.teamRosters && typeof saved.teamRosters === "object" && !Array.isArray(saved.teamRosters)) {
      Object.entries(saved.teamRosters).forEach(([key, player]) => {
        if (typeof player === "string" && player.trim()) teamRosters[key] = player.trim();
      });
    }
    state = {
      ...DEFAULT_STATE,
      ...saved,
      lastScrimDateKey: typeof saved.lastScrimDateKey === "string" ? saved.lastScrimDateKey : "",
      ourTeam: typeof saved.ourTeam === "string" ? saved.ourTeam : DEFAULT_STATE.ourTeam,
      opponentTeam: matchOpponentTeams[currentMatchKey],
      matchOpponentTeams,
      gameNumber,
      leagueMode: saved.leagueMode === "LCK" ? "LCK" : "LCK CL",
      notes: typeof saved.notes === "string" ? saved.notes : "",
      editingScrimIds: saved.editingScrimIds && typeof saved.editingScrimIds === "object" && !Array.isArray(saved.editingScrimIds)
        ? Object.fromEntries(Object.entries(saved.editingScrimIds).filter(([game, id]) => /^\d+$/.test(game) && typeof id === "string"))
        : {},
      gamePatches,
      patchVersion: gamePatches[String(gameNumber)],
      firstPick: saved.firstPick === "선픽" || saved.firstPick === "후픽" ? saved.firstPick : "미정",
      result: saved.result === "승" || saved.result === "패" ? saved.result : "미정",
      teamRosters,
      records: Array.isArray(saved.records) ? saved.records.map(normalizeLocalRecord) : [],
      historyUndo: Array.isArray(saved.historyUndo)
        ? saved.historyUndo.slice(-50).map((entry) => ({
          record: entry?.record || entry,
          index: Number.isInteger(entry?.index) ? entry.index : (Array.isArray(saved.records) ? saved.records.length : 0),
        })).filter((entry) => typeof entry.record?.id === "string")
        : [],
      actions: Array.isArray(saved.actions) && saved.actions.length === 20 ? saved.actions : Array(20).fill(null),
      blueTeam: saved.blueTeam === "상대 팀" || saved.blueTeam === "OPPONENT"
        ? "OPPONENT"
        : saved.blueTeam === "우리 팀" || saved.blueTeam === "OUR" ? "OUR" : "미정",
      matchType: "스크림",
      league: typeof saved.league === "string" ? saved.league : "",
      seriesUsed: saved.seriesUsed && typeof saved.seriesUsed === "object" ? saved.seriesUsed : {},
      gameDrafts: saved.gameDrafts && typeof saved.gameDrafts === "object" ? saved.gameDrafts : {},
      gameDraftHistory: saved.gameDraftHistory && typeof saved.gameDraftHistory === "object" ? saved.gameDraftHistory : {},
      gameMetadata,
      actionHistory: Array.isArray(saved.actionHistory) ? saved.actionHistory : [],
      gameResults: saved.gameResults && typeof saved.gameResults === "object" ? saved.gameResults : {},
      pools: normalizeSavedPools(saved.pools),
      temporaryChampions: normalizeTemporaryChampions(saved.temporaryChampions),
      leagueDrafts: saved.leagueDrafts && typeof saved.leagueDrafts === "object" && !Array.isArray(saved.leagueDrafts)
        ? saved.leagueDrafts
        : {},
    };
    delete state.settings;
    legacyRecordsToMigrate = [...state.records];
    const currentGameKey = String(gameNumber);
    if (!Object.prototype.hasOwnProperty.call(state.gameMetadata, currentGameKey)) {
      state.gameMetadata[currentGameKey] = normalizeGameMetadata(state);
    }
    state.actionHistory = state.actionHistory.filter((index) => Number.isInteger(index) && state.actions[index]);
    if (!state.actionHistory.length) state.actionHistory = state.actions.flatMap((entry, index) => entry ? [index] : []);
  } catch (error) {
    console.error("Could not read the saved draft.", error);
    showToast("이 브라우저에 저장된 데이터를 읽지 못했습니다. 저장 공간을 확인해 주세요.", "error");
  }
}

function persistState() {
  try {
    state.gameDrafts[String(state.gameNumber)] = state.actions.map((entry) => entry ? { ...entry } : null);
    state.gameDraftHistory[String(state.gameNumber)] = [...state.actionHistory];
    state.gameResults[String(state.gameNumber)] = state.result;
    state.gameMetadata[String(state.gameNumber)] = normalizeGameMetadata(state);
    state.matchOpponentTeams[String(matchStartGame(state.gameNumber))] = state.opponentTeam;
    const savedState = { ...state };
    delete savedState.settings;
    if (sharedRecordsMode === "remote") {
      savedState.records = [];
      savedState.historyUndo = [];
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedState));
    $("saved-indicator").innerHTML = '<span class="save-check">✓</span> 자동 저장됨';
    return true;
  } catch (error) {
    console.error("Could not save the draft locally.", error);
    showToast("브라우저 저장 공간에 기록하지 못했습니다. 브라우저 저장 설정을 확인해 주세요.", "error");
    $("saved-indicator").textContent = "저장 실패";
    return false;
  }
}

function updateRequiredFieldIndicators() {
  const missingOurTeam = !$("our-team").value.trim();
  const missingOpponent = !$("opponent-team").value.trim();
  ["our-team", "patch-version", "opponent-team", "blue-team", "first-pick", "match-result"].forEach((id) => {
    const field = $(id);
    const missing = id === "our-team"
      ? missingOurTeam
      : id === "opponent-team"
        ? missingOpponent
        : !field.value.trim() || (id !== "patch-version" && field.value === "미정");
    field.classList.toggle("field-missing", missing);
    field.setAttribute("aria-invalid", String(missing));
  });
}

function normalizeGameMetadata(metadata) {
  metadata = metadata && typeof metadata === "object" ? metadata : {};
  const blueTeam = metadata.blueTeam === "OUR" || metadata.blueTeam === "우리 팀"
    ? "OUR"
    : metadata.blueTeam === "OPPONENT" || metadata.blueTeam === "상대 팀" ? "OPPONENT" : "미정";
  const firstPick = metadata.firstPick === "선픽" || metadata.firstPick === "후픽" ? metadata.firstPick : "미정";
  const result = metadata.result === "승" || metadata.result === "패" ? metadata.result : "미정";
  return { blueTeam, firstPick, result };
}

function metadataForGame(gameNumber) {
  return normalizeGameMetadata(state.gameMetadata[String(gameNumber)]);
}

function opponentTeamForGame(gameNumber) {
  const matchKey = String(matchStartGame(gameNumber));
  if (Object.prototype.hasOwnProperty.call(state.matchOpponentTeams, matchKey)) {
    return state.matchOpponentTeams[matchKey];
  }
  return matchStartGame(gameNumber) === matchStartGame(state.gameNumber) ? state.opponentTeam : "";
}

function currentMetadataFromForm() {
  return normalizeGameMetadata({
    blueTeam: $("blue-team").value,
    firstPick: $("first-pick").value,
    result: $("match-result").value,
  });
}

function showToast(message, type = "success", timeout = 3600) {
  const region = $("toast-region");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  const symbol = document.createElement("span");
  symbol.className = "toast-symbol";
  symbol.textContent = type === "error" ? "!" : "✓";
  const text = document.createElement("span");
  text.textContent = message;
  toast.append(symbol, text);
  region.replaceChildren(toast);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (toast.parentElement === region) toast.remove();
  }, timeout);
}

function showCenterPopup(message, title = "안내") {
  if ($("center-popup-modal").hidden) centerPopupReturnFocus = document.activeElement;
  $("center-popup-title").textContent = title;
  $("center-popup-message").textContent = message;
  $("center-popup-modal").hidden = false;
  $("center-popup-confirm").focus();
}

function closeCenterPopup() {
  $("center-popup-modal").hidden = true;
  const canRestoreFocus = centerPopupReturnFocus instanceof HTMLElement
    && centerPopupReturnFocus.isConnected
    && !centerPopupReturnFocus.hidden
    && centerPopupReturnFocus.getClientRects().length > 0;
  (canRestoreFocus ? centerPopupReturnFocus : $("match-result")).focus();
  centerPopupReturnFocus = null;
}

function teamName(team) {
  if (!state.blueTeam || state.blueTeam === "미정") return "미정";
  const ourTeam = state.ourTeam || "우리 팀";
  const opponentTeam = state.opponentTeam || "상대 팀";
  const blueIsOurs = state.blueTeam !== "OPPONENT" && state.blueTeam !== "상대 팀";
  if (team === "BLUE") return displayTeamName(blueIsOurs ? ourTeam : opponentTeam);
  return displayTeamName(blueIsOurs ? opponentTeam : ourTeam);
}

function draftOrder() {
  const first = state.firstPick === "후픽" ? "RED" : "BLUE";
  const second = first === "BLUE" ? "RED" : "BLUE";
  return DRAFT_SEQUENCE.map(({ kind, team }) => ({ kind, team: team === "FIRST" ? first : second }));
}

function currentStep() {
  return state.actions.findIndex((entry) => !entry);
}

function draftSelectionStep() {
  return selectedSlotIndex !== null && !state.actions[selectedSlotIndex]
    ? selectedSlotIndex
    : currentStep();
}

function clearNoBanEnterSequence() {
  if (noBanEnterTimerId !== null) window.clearTimeout(noBanEnterTimerId);
  noBanEnterTimerId = null;
  noBanEnterStep = null;
}

function actionAt(index) {
  return draftOrder()[index];
}

function normalizeChampionId(value) {
  return String(value || "").toLocaleLowerCase("en").replace(/[^a-z0-9]/g, "");
}

function championById(id) {
  const normalizedId = normalizeChampionId(id);
  const aliasId = CHAMPION_ID_ALIASES[normalizedId] || normalizedId;
  return championList.find((champion) => normalizeChampionId(champion.id) === aliasId)
    || championList.find((champion) => champion.name === id);
}

function championImageUrl(champion) {
  return champion?.image?.full && championVersion
    ? `https://ddragon.leagueoflegends.com/cdn/${championVersion}/img/champion/${champion.image.full}`
    : "";
}

function defaultChampionPools() {
  return Object.fromEntries(POOL_LANE_IDS.map((laneId) => [
    laneId,
    laneId === "OP" ? [...OP_CHAMPIONS] : [...POOL[laneId]],
  ]));
}

function poolForLane(laneId) {
  const saved = state.pools?.[state.leagueMode]?.[laneId];
  if (Array.isArray(saved)) return saved;
  return laneId === "OP" ? OP_CHAMPIONS : POOL[laneId] || [];
}

function excludedChampionIds() {
  const selectedThisGame = state.actions.filter(Boolean).map((entry) => entry.id);
  const previousGames = state.seriesUsed[String(state.gameNumber)] || [];
  return new Set([...selectedThisGame, ...previousGames]);
}

function getPreferredLane(championId) {
  const index = LANES.findIndex((lane) => poolForLane(lane.id).includes(championId));
  return index < 0 ? LANES.find((lane) => lane.id === "TOP") : LANES[index];
}

function makeChampionCard(champion) {
  const card = document.createElement("button");
  const lane = getPreferredLane(champion.id);
  const excluded = excludedChampionIds().has(champion.id);
  const previous = (state.seriesUsed[String(state.gameNumber)] || []).includes(champion.id);
  const canSelect = !excluded || previous;
  card.type = "button";
  card.className = `champion-card${excluded ? " disabled" : ""}`;
  card.dataset.championId = champion.id;
  card.draggable = !excluded && currentStep() >= 0;
  card.disabled = !canSelect || currentStep() === -1;
  card.title = excluded ? (previous ? "피어리스 제한 챔피언입니다. 클릭하여 선택할 수 있습니다." : "이번 세트에서 이미 밴/픽한 챔피언입니다.") : `${champion.name} 선택`;
  card.setAttribute("aria-label", excluded ? `${champion.name}, ${previous ? "피어리스 제한, 클릭하여 선택 가능" : "이번 세트 사용됨"}` : `${champion.name} 선택 가능`);

  const imageWrap = document.createElement("span");
  imageWrap.className = "champion-image-wrap";
  const imageUrl = championImageUrl(champion);
  if (imageUrl) {
    const image = document.createElement("img");
    image.className = "champion-image";
    image.alt = "";
    image.loading = "lazy";
    image.src = imageUrl;
    image.addEventListener("error", () => { image.hidden = true; });
    imageWrap.appendChild(image);
  } else {
    imageWrap.classList.add("champion-image-placeholder");
    imageWrap.textContent = champion.name;
  }

  const laneMark = document.createElement("span");
  laneMark.className = "champion-lane";
  laneMark.textContent = lane.mark;
  laneMark.title = `${lane.label} 추천`;
  imageWrap.appendChild(laneMark);
  if (excluded) {
    const stateLabel = document.createElement("span");
    stateLabel.className = `champion-state${previous ? " locked" : ""}`;
    stateLabel.textContent = previous ? "PIERLESS" : (state.actions.some((entry) => entry?.id === champion.id && entry.kind === "BAN") ? "BANNED" : "PICKED");
    imageWrap.appendChild(stateLabel);
  }

  const label = document.createElement("span");
  label.className = "champion-name";
  label.textContent = champion.name;
  card.append(imageWrap, label);
  if (canSelect) {
    card.addEventListener("click", () => chooseChampion(champion.id));
  }
  if (!excluded) {
    card.addEventListener("dragstart", (event) => {
      event.dataTransfer.setData("text/plain", champion.id);
      event.dataTransfer.effectAllowed = "copy";
    });
  }
  return card;
}

function expandJamo(value) {
  return value.replace(/[ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ]/g, (character) => ({
    ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ",
    ㄼ: "ㄹㅂ", ㄽ: "ㄹㅅ", ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ", ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ",
  })[character]);
}

function normalizeInitials(value) {
  return expandJamo(value).replace(/[ㄲㄸㅃㅆㅉ]/g, (character) => ({
    ㄲ: "ㄱ", ㄸ: "ㄷ", ㅃ: "ㅂ", ㅆ: "ㅅ", ㅉ: "ㅈ",
  })[character]);
}

function initials(value) {
  return [...value].map((character) => {
    const code = character.charCodeAt(0) - 0xac00;
    return code >= 0 && code <= 11171 ? "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"[Math.floor(code / 588)] : character;
  }).join("");
}

function dubeolsikToJamo(value) {
  const keyboard = {
    q: "ㅂ", w: "ㅈ", e: "ㄷ", r: "ㄱ", t: "ㅅ", y: "ㅛ", u: "ㅕ", i: "ㅑ",
    o: "ㅐ", p: "ㅔ", a: "ㅁ", s: "ㄴ", d: "ㅇ", f: "ㄹ", g: "ㅎ", h: "ㅗ",
    j: "ㅓ", k: "ㅏ", l: "ㅣ", z: "ㅋ", x: "ㅌ", c: "ㅊ", v: "ㅍ", b: "ㅠ",
    n: "ㅜ", m: "ㅡ",
  };
  const shifted = { Q: "ㅃ", W: "ㅉ", E: "ㄸ", R: "ㄲ", T: "ㅆ", O: "ㅒ", P: "ㅖ" };
  return [...String(value || "")].map((character) =>
    shifted[character] || keyboard[character.toLowerCase()] || character,
  ).join("");
}

function composeHangulJamo(value) {
  const initials = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
  const vowels = ["ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ"];
  const finals = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
  const initialIndex = new Map(initials.map((character, index) => [character, index]));
  const vowelIndex = new Map(vowels.map((character, index) => [character, index]));
  const finalIndex = new Map(finals.map((character, index) => [character, index]));
  const compoundVowels = {
    "ㅗㅏ": "ㅘ", "ㅗㅐ": "ㅙ", "ㅗㅣ": "ㅚ", "ㅘㅣ": "ㅙ",
    "ㅜㅓ": "ㅝ", "ㅜㅔ": "ㅞ", "ㅜㅣ": "ㅟ", "ㅝㅣ": "ㅞ", "ㅡㅣ": "ㅢ",
  };
  const compoundFinals = {
    "ㄱㅅ": "ㄳ", "ㄴㅈ": "ㄵ", "ㄴㅎ": "ㄶ", "ㄹㄱ": "ㄺ", "ㄹㅁ": "ㄻ",
    "ㄹㅂ": "ㄼ", "ㄹㅅ": "ㄽ", "ㄹㅌ": "ㄾ", "ㄹㅍ": "ㄿ", "ㄹㅎ": "ㅀ",
    "ㅂㅅ": "ㅄ",
  };
  const splitFinals = {
    "ㄳ": ["ㄱ", "ㅅ"], "ㄵ": ["ㄴ", "ㅈ"], "ㄶ": ["ㄴ", "ㅎ"], "ㄺ": ["ㄹ", "ㄱ"],
    "ㄻ": ["ㄹ", "ㅁ"], "ㄼ": ["ㄹ", "ㅂ"], "ㄽ": ["ㄹ", "ㅅ"], "ㄾ": ["ㄹ", "ㅌ"],
    "ㄿ": ["ㄹ", "ㅍ"], "ㅀ": ["ㄹ", "ㅎ"], "ㅄ": ["ㅂ", "ㅅ"],
  };
  let result = "";
  let initial = null;
  let vowel = null;
  let final = "";

  const flush = () => {
    if (initial !== null && vowel !== null) {
      result += String.fromCharCode(0xac00 + (initial * 21 + vowel) * 28 + finalIndex.get(final));
    } else if (initial !== null) {
      result += initials[initial];
    } else if (vowel !== null) {
      result += vowels[vowel];
    }
    initial = null;
    vowel = null;
    final = "";
  };

  for (const character of String(value || "")) {
    if (vowelIndex.has(character)) {
      const nextVowel = vowelIndex.get(character);
      if (initial === null && vowel === null) {
        vowel = nextVowel;
      } else if (initial === null && vowel !== null) {
        const combined = compoundVowels[`${vowels[vowel]}${character}`];
        if (combined) vowel = vowelIndex.get(combined);
        else {
          flush();
          vowel = nextVowel;
        }
      } else if (initial !== null && vowel === null) {
        vowel = nextVowel;
      } else if (vowel !== null && final === "") {
        const combined = compoundVowels[`${vowels[vowel]}${character}`];
        if (combined) vowel = vowelIndex.get(combined);
        else {
          flush();
          result += character;
        }
      } else if (final) {
        const split = splitFinals[final] || ["", final];
        const keptFinal = split[0];
        const carriedInitial = split[1];
        final = keptFinal;
        flush();
        initial = initialIndex.get(carriedInitial);
        vowel = nextVowel;
      } else {
        flush();
        result += character;
      }
      continue;
    }

    if (initialIndex.has(character)) {
      if (initial === null && vowel !== null) {
        flush();
        initial = initialIndex.get(character);
      } else if (initial === null) {
        initial = initialIndex.get(character);
      } else if (vowel === null) {
        flush();
        initial = initialIndex.get(character);
      } else if (!finalIndex.has(character)) {
        flush();
        initial = initialIndex.get(character);
      } else if (!final) {
        final = character;
      } else {
        const combined = compoundFinals[`${final}${character}`];
        if (combined) final = combined;
        else {
          flush();
          initial = initialIndex.get(character);
        }
      }
      continue;
    }

    flush();
    result += character;
  }
  flush();
  return result;
}

function championSearchTerms(value) {
  const original = String(value || "").trim();
  if (!original) return [];
  const sources = [
    original,
    original.replace(/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ]/gi, ""),
    ...original.split(/\s+/).filter(Boolean),
  ];
  const terms = new Set();
  sources.forEach((source) => {
    const normalized = source.toLocaleLowerCase("ko");
    const clean = normalized.replace(/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ]/g, "");
    if (clean) terms.add(clean);
    if (/[a-z]/i.test(source)) {
      [source, source.toLowerCase()].forEach((keyboardInput) => {
        const jamo = dubeolsikToJamo(keyboardInput);
        const cleanJamo = jamo.replace(/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ]/gi, "");
        if (cleanJamo) terms.add(cleanJamo);
        const composed = composeHangulJamo(jamo).replace(/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ]/gi, "");
        if (composed) terms.add(composed);
      });
    }
  });
  return [...terms].filter(Boolean);
}

function normalizeText(value) {
  return String(value || "").toLocaleLowerCase("ko").replace(/\s+/g, "");
}

const CHAMPION_ALIASES = {
  "갱플랭크": ["갱플"],
  "그라가스": ["그라", "글가"],
  "그레이브즈": ["그브"],
  "노틸러스": ["노틸"],
  "누누와 윌럼프": ["누누"],
  "니달리": ["니달"],
  "다리우스": ["다리"],
  "다이애나": ["다애"],
  "드레이븐": ["드븐"],
  "레나타 글라스크": ["레나타"],
  "레넥톤": ["레넥"],
  "르블랑": ["르블"],
  "리 신": ["리신"],
  "리산드라": ["리산"],
  "마스터 이": ["마이"],
  "마오카이": ["마오"],
  "말파이트": ["말파"],
  "모데카이저": ["모데"],
  "모르가나": ["몰가"],
  "문도 박사": ["문도"],
  "미스 포츈": ["미포"],
  "볼리베어": ["볼베"],
  "블라디미르": ["블라디"],
  "블리츠크랭크": ["블츠", "블크", "블리츠"],
  "사일러스": ["사일"],
  "세주아니": ["세주"],
  "신 짜오": ["짜오", "신짜오"],
  "아우렐리온 솔": ["아우솔"],
  "아트록스": ["아트"],
  "아펠리오스": ["아펠"],
  "알리스타": ["알리"],
  "오리아나": ["오리"],
  "이렐리아": ["이렐"],
  "이즈리얼": ["이즈"],
  "일라오이": ["일라"],
  "자르반 4세": ["자르반", "잘반"],
  "카시오페아": ["카시"],
  "카타리나": ["카타"],
  "칼리스타": ["칼리"],
  "케이틀린": ["케틀"],
  "킨드레드": ["킨드"],
  "탐 켄치": ["켄치", "탐켄"],
  "트리스타나": ["트타", "트리"],
  "트린다미어": ["트린"],
  "트위스티드 페이트": ["트페", "xmfp"],
  "판테온": ["판테", "빵테"],
  "피들스틱": ["피들"],
  "하이머딩거": ["하딩", "딩거"],
};

const CHAMPION_ALIASES_BY_NAME = new Map(
  Object.entries(CHAMPION_ALIASES).map(([name, aliases]) => [normalizeText(name), aliases]),
);

function championSearchValues(champion) {
  const aliases = CHAMPION_ALIASES_BY_NAME.get(normalizeText(champion.name)) || [];
  const values = [champion.name, champion.id, ...aliases];
  return values.map((value) => ({
    normalized: normalizeText(value),
    initials: normalizeInitials(initials(value).replace(/\s+/g, "")),
  }));
}

function resolveChampionByNameOrAlias(value) {
  const query = normalizeText(value);
  if (!query) return null;
  const officialMatch = championList.find((champion) => (
    normalizeText(champion.name) === query || normalizeText(champion.id) === query
  ));
  if (officialMatch) return officialMatch;
  const aliasMatches = championList.filter((champion) => (
    (CHAMPION_ALIASES_BY_NAME.get(normalizeText(champion.name)) || [])
      .some((alias) => normalizeText(alias) === query)
  ));
  return aliasMatches.length === 1 ? aliasMatches[0] : null;
}

function championMatchesExactSearch(champion, search) {
  const terms = championSearchTerms(search).map(normalizeText);
  if (!terms.length) return false;
  const values = championSearchValues(champion).map(({ normalized }) => normalized);
  return terms.some((term) => values.includes(term));
}

function matchesChampionQuery(champion, search) {
  const terms = championSearchTerms(search);
  if (!terms.length) return true;
  const values = championSearchValues(champion);
  return terms.some((term) => {
    const normalizedTerm = normalizeInitials(term);
    const compactTerm = normalizeText(term);
    return values.some(({ normalized, initials: valueInitials }) => normalized.includes(compactTerm)
      || valueInitials.includes(normalizedTerm));
  });
}

function championEntriesForLane(laneId, search = state.search, sortAlphabetically = true) {
  const selected = laneId === "ALL"
    ? championList.map((champion) => champion.id)
    : poolForLane(laneId);
  const seen = new Set();
  const entries = [...selected]
    .filter((id) => !seen.has(id) && seen.add(id))
    .map(championById)
    .filter((champion) => champion && matchesChampionQuery(champion, search));
  if (sortAlphabetically) entries.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return entries;
}

function renderChampions() {
  const grid = $("champion-grid");
  const textMode = championListViewMode === "TEXT";
  const showNoBan = matchesChampionQuery({ id: "", name: "노밴" }, state.search);
  $("lane-tabs").hidden = textMode;
  grid.classList.toggle("text-champion-grid", textMode);
  if (!championList.length) {
    grid.replaceChildren();
    if (showNoBan) grid.appendChild(makeNoBanCard(textMode));
    const message = document.createElement("div");
    message.className = "empty-pool";
    message.textContent = "챔피언 정보를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.";
    grid.appendChild(message);
    return;
  }
  if (textMode) {
    renderTextChampionCategories(grid, showNoBan);
    return;
  }
  const entries = championEntriesForLane(state.activeLane);
  const selectedThisGame = new Set(state.actions.filter(Boolean).map((entry) => entry.id));
  grid.classList.remove("has-no-ban");
  grid.replaceChildren();
  if (!entries.length && !showNoBan) {
    const message = document.createElement("div");
    message.className = "empty-pool";
    message.textContent = state.search.trim() ? "검색 결과가 없습니다." : "이 포지션에 등록된 챔피언이 없습니다.";
    grid.appendChild(message);
  } else {
    entries.forEach((champion) => grid.appendChild(makeChampionCard(champion)));
  }
  if (showNoBan) grid.prepend(makeNoBanCard());
  const unavailable = [...excludedChampionIds()].filter((id) => entries.some((champion) => champion.id === id)).length;
  $("champion-total").textContent = `${entries.length}명`;
  $("lane-all-count").textContent = String(championList.length);
  $("pool-count").textContent = unavailable
    ? `${entries.length}명 · ${unavailable}명 비활성`
    : state.activeLane === "ALL" ? `전체 챔피언 · ${entries.length}명` : `포지션 추천 · ${entries.length}명`;
}

function renderTextChampionCategories(grid, showNoBan) {
  const positionCategories = TEXT_CHAMPION_CATEGORIES.map((category) => ({
    ...category,
    entries: championEntriesForLane(category.id, state.search, false),
  }));
  const allEntries = championEntriesForLane("ALL");
  const entriesByCategory = [
    ...positionCategories,
    { id: "ALL", label: "전체", entries: allEntries },
  ];
  grid.replaceChildren();
  if (showNoBan && !allEntries.length) {
    grid.appendChild(makeNoBanCard(true));
    $("champion-total").textContent = "0명";
    $("lane-all-count").textContent = String(championList.length);
    $("pool-count").textContent = "텍스트 목록 · 0개 · 6개 분류 + 전체";
    return;
  }
  if (showNoBan) grid.appendChild(makeNoBanCard(true));
  entriesByCategory.forEach((category) => {
    const section = document.createElement("section");
    section.className = `champion-text-category${category.id === "ALL" ? " champion-text-category-all" : ""}`;
    section.dataset.lane = category.id;
    const heading = document.createElement("div");
    heading.className = "champion-text-category-heading";
    const title = document.createElement("h3");
    title.textContent = category.label;
    const count = document.createElement("span");
    count.textContent = `${category.entries.length}`;
    heading.append(title, count);
    const list = document.createElement("div");
    list.className = "champion-text-category-list";
    if (category.entries.length) {
      category.entries.forEach((champion) => list.appendChild(makeTextChampionButton(champion)));
    } else {
      const empty = document.createElement("span");
      empty.className = "champion-text-category-empty";
      empty.textContent = state.search.trim() ? "검색 결과 없음" : "등록된 챔피언 없음";
      list.appendChild(empty);
    }
    if (category.id !== "ALL") list.appendChild(makeChampionPoolAddButton(category.id));
    section.append(heading, list);
    grid.appendChild(section);
  });
  $("champion-total").textContent = `${allEntries.length}명`;
  $("lane-all-count").textContent = String(championList.length);
  $("pool-count").textContent = `텍스트 목록 · ${allEntries.length}개 · 6개 분류 + 전체`;
}

function makeNoBanCard(textMode = false) {
  const noBan = document.createElement("button");
  noBan.type = "button";
  noBan.className = `no-ban-card${textMode ? " text-no-ban-card" : ""}`;
  noBan.textContent = "노밴";
  noBan.title = "현재 밴 슬롯을 비워 둡니다.";
  const step = draftSelectionStep();
  noBan.disabled = actionAt(step)?.kind !== "BAN";
  noBan.addEventListener("click", chooseNoBan);
  return noBan;
}

function makeTextChampionButton(champion) {
  const button = document.createElement("button");
  const selectedAction = state.actions.find((entry) => entry?.id === champion.id);
  const previousGameExcluded = (state.seriesUsed?.[String(state.gameNumber)] || []).includes(champion.id);
  const unavailable = Boolean(selectedAction) || previousGameExcluded;
  const selectedLabel = selectedAction?.kind === "BAN"
    ? "이번 세트 밴 완료"
    : selectedAction
      ? "이번 세트 픽 완료"
      : previousGameExcluded ? "피어리스 제한" : "";
  button.type = "button";
  button.className = `champion-text-button${unavailable ? " selected" : ""}`;
  button.dataset.championId = champion.id;
  button.textContent = [...champion.name].slice(0, 4).join("");
  button.title = unavailable
    ? `${champion.name} · ${selectedLabel}`
    : `${champion.name} 선택`;
  button.setAttribute("aria-label", unavailable
    ? `${champion.name}, ${selectedLabel}`
    : `${champion.name} 선택`);
  button.disabled = unavailable || currentStep() === -1;
  if (!unavailable) button.addEventListener("click", () => chooseChampion(champion.id));
  return button;
}

function makeChampionPoolAddButton(laneId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "champion-text-button champion-pool-add-button";
  button.textContent = "+ 추가";
  button.title = `${TEXT_CHAMPION_CATEGORIES.find((category) => category.id === laneId)?.label} 목록에 챔피언 추가`;
  button.addEventListener("click", () => openChampionPoolPicker(laneId));
  return button;
}

function makeChampionPoolPickerCard(champion) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "champion-card pool-picker-card";
  card.title = `${champion.name}을(를) 목록에 추가`;
  const imageWrap = document.createElement("span");
  imageWrap.className = "champion-image-wrap";
  const imageUrl = championImageUrl(champion);
  if (imageUrl) {
    const image = document.createElement("img");
    image.className = "champion-image";
    image.alt = "";
    image.loading = "lazy";
    image.src = imageUrl;
    image.addEventListener("error", () => { image.hidden = true; });
    imageWrap.appendChild(image);
  } else {
    imageWrap.classList.add("champion-image-placeholder");
    imageWrap.textContent = champion.name;
  }
  const name = document.createElement("span");
  name.className = "champion-name";
  name.textContent = champion.name;
  card.append(imageWrap, name);
  card.addEventListener("click", () => addChampionToPool(champion.id));
  return card;
}

function renderChampionPoolPicker() {
  const grid = $("champion-pool-picker-grid");
  const laneId = $("champion-pool-picker-lane").value;
  const inPool = new Set(poolForLane(laneId));
  const search = $("champion-pool-picker-search").value;
  const entries = championList
    .filter((champion) => !inPool.has(champion.id) && matchesChampionQuery(champion, search))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  grid.replaceChildren();
  if (!entries.length) {
    const message = document.createElement("div");
    message.className = "empty-pool";
    message.textContent = search.trim() ? "검색 결과가 없습니다." : "이 목록에 추가할 챔피언이 없습니다.";
    grid.appendChild(message);
    return;
  }
  entries.forEach((champion) => grid.appendChild(makeChampionPoolPickerCard(champion)));
}

function openChampionPoolPicker(laneId = state.activeLane) {
  $("champion-pool-picker-lane").value = laneId === "ALL" ? "TOP" : laneId;
  $("champion-pool-picker-search").value = "";
  renderChampionPoolPicker();
  $("champion-pool-picker-modal").hidden = false;
  $("champion-pool-picker-search").focus();
}

function closeChampionPoolPicker() {
  $("champion-pool-picker-modal").hidden = true;
  $("champion-search").focus();
}

function addChampionToPool(championId) {
  const champion = championById(championId);
  const laneId = $("champion-pool-picker-lane").value;
  if (!champion || !POOL_LANE_IDS.includes(laneId)) {
    showToast("챔피언 목록을 확인하지 못했습니다.", "error");
    return;
  }
  const leaguePools = { ...(state.pools?.[state.leagueMode] || {}) };
  leaguePools[laneId] = [...new Set([...poolForLane(laneId), championId])];
  state.pools = { ...(state.pools || {}), [state.leagueMode]: leaguePools };
  persistState();
  renderChampions();
  closeChampionPoolPicker();
  showToast(`${champion.name}을(를) ${laneId === "OP" ? "OP" : LANES.find((lane) => lane.id === laneId).label} 목록에 추가했습니다.`);
}

async function loadChampions() {
  try {
    const versionResponse = await fetch("https://ddragon.leagueoflegends.com/api/versions.json");
    if (!versionResponse.ok) throw new Error(`Data Dragon 버전 요청 실패 (${versionResponse.status})`);
    const versions = await versionResponse.json();
    if (!Array.isArray(versions) || !versions[0]) throw new Error("Data Dragon 버전 정보가 올바르지 않습니다.");
    championVersion = versions[0];
    const championResponse = await fetch(`https://ddragon.leagueoflegends.com/cdn/${championVersion}/data/ko_KR/champion.json`);
    if (!championResponse.ok) throw new Error(`챔피언 정보 요청 실패 (${championResponse.status})`);
    const data = await championResponse.json();
    championList = Object.values(data.data || {}).map((champion) => ({
      id: champion.id,
      name: champion.name,
      image: champion.image,
    }));
    championList.push(...state.temporaryChampions.map((champion) => ({
      ...champion,
      image: null,
      temporary: true,
    })));
    renderChampions();
    renderDraftHistory();
  } catch (error) {
    console.error("Could not load champion data.", error);
    championList = state.temporaryChampions.map((champion) => ({
      ...champion,
      image: null,
      temporary: true,
    }));
    renderChampions();
    showToast("챔피언 이미지를 불러오지 못했습니다. 인터넷 연결 상태를 확인해 주세요.", "error", 5500);
  }
}

function makePositionButton(index, action, entry, lane) {
  const button = document.createElement("button");
  const active = entry.lane === lane.id;
  const assignedElsewhere = state.actions.some((other, otherIndex) => otherIndex !== index
    && other?.kind === "PICK" && other.team === action.team && other.lane === lane.id);
  button.type = "button";
  button.className = `slot-position-button${active ? " active" : ""}`;
  button.dataset.position = lane.id;
  button.disabled = assignedElsewhere && !active;
  button.setAttribute("aria-label", `${lane.label} 포지션 ${active ? "해제" : assignedElsewhere ? "이미 지정됨" : "선택"}`);
  button.setAttribute("aria-pressed", String(active));
  button.title = `${lane.label}${active ? " 포지션 해제" : assignedElsewhere ? " 포지션은 이미 다른 픽에 지정됨" : " 포지션 선택"}`;
  const icon = document.createElement("img");
  icon.src = POSITION_MARK_URLS[lane.id];
  icon.alt = "";
  icon.draggable = false;
  button.appendChild(icon);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    const current = state.actions[index];
    if (!current) return;
    if (current.lane === lane.id) {
      state.actions[index] = { ...current, lane: null };
    } else {
      const alreadyAssigned = state.actions.some((other, otherIndex) => otherIndex !== index
        && other?.kind === "PICK" && other.team === action.team && other.lane === lane.id);
      if (alreadyAssigned) return;
      state.actions[index] = { ...current, lane: lane.id };
    }
    persistState();
    maybeAutoSaveCurrentGame();
    renderBoard();
  });
  return button;
}

function makeSlot(index, kind) {
  const action = actionAt(index);
  const entry = state.actions[index];
  const step = currentStep();
  const slot = document.createElement("div");
  slot.className = `draft-slot${entry ? "" : " empty"}${entry?.noBan ? " no-ban" : ""}${index === (selectedSlotIndex ?? step) ? " active" : ""}${action.team === "RED" ? " red-side" : ""}${kind === "PICK" ? " pick-slot" : ""}`;
  slot.dataset.index = String(index);
  const positionLabel = entry?.kind === "PICK"
    ? LANES.find((lane) => lane.id === entry.lane)?.label || "포지션 미지정"
    : "";
  const main = document.createElement("button");
  main.type = "button";
  main.className = "draft-slot-main";
  main.setAttribute("aria-label", `${teamName(action.team)} ${action.kind === "BAN" ? "밴" : "픽"}${entry ? `: ${entry.noBan ? "노밴" : championById(entry.id)?.name || entry.id}${positionLabel ? ` · ${positionLabel}` : ""}` : ": 미선택"}`);
  const team = document.createElement("span");
  team.className = "slot-team";
  team.title = `${teamName(action.team)} · ${action.team === "BLUE" ? "블루" : "레드"}`;
  const number = document.createElement("span");
  number.className = "slot-index";
  const slotNumber = draftOrder().slice(0, index).filter((entry) => entry.kind === kind && entry.team === action.team).length + 1;
  number.textContent = `${kind === "BAN" ? "B" : "P"}${slotNumber}`;
  const sideLabel = document.createElement("span");
  sideLabel.className = "slot-side-label";
  sideLabel.textContent = teamName(action.team);
  const avatar = document.createElement("span");
  avatar.className = "slot-avatar";
  const name = document.createElement("span");
  name.className = "slot-champion";

  if (entry) {
    const champion = entry.noBan ? null : championById(entry.id);
    if (champion) {
      const imageUrl = championImageUrl(champion);
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = "";
        avatar.appendChild(image);
      } else slot.classList.add("temporary-champion-slot");
      name.textContent = champion.name;
    }
    if (entry.noBan) name.textContent = "노밴";
    main.append(avatar, name, sideLabel, team);
    main.addEventListener("click", () => clearFrom(index));
    main.title = "이 슬롯의 선택을 취소합니다.";
  } else {
    main.append(team, number, name, sideLabel);
    main.addEventListener("click", () => {
      selectedSlotIndex = index;
      renderBoard();
      renderChampions();
    });
  }
  slot.appendChild(main);
  if (entry?.kind === "PICK") {
    const controls = document.createElement("div");
    controls.className = `slot-position-controls ${action.team === "BLUE" ? "blue" : "red"}`;
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", `${teamName(action.team)} ${championById(entry.id)?.name || entry.id} 포지션 선택`);
    LANES.forEach((lane) => controls.appendChild(makePositionButton(index, action, entry, lane)));
    slot.appendChild(controls);
  }
  slot.addEventListener("dragover", (event) => {
    if (!state.actions[index]) event.preventDefault();
    event.dataTransfer.dropEffect = !state.actions[index] ? "copy" : "none";
    if (!state.actions[index]) slot.classList.add("drag-target");
  });
  slot.addEventListener("dragleave", () => slot.classList.remove("drag-target"));
  slot.addEventListener("drop", (event) => {
    event.preventDefault();
    slot.classList.remove("drag-target");
    const championId = event.dataTransfer.getData("text/plain");
    if (state.actions[index]) {
      showToast("이미 채워진 슬롯입니다. 먼저 비워 주세요.", "error");
      return;
    }
    selectedSlotIndex = index;
    chooseChampion(championId);
  });
  return slot;
}

function renderBoard() {
  const selectionStep = draftSelectionStep();
  if (noBanEnterStep !== null
    && (selectionStep !== noBanEnterStep || actionAt(selectionStep)?.kind !== "BAN")) {
    clearNoBanEnterSequence();
  }
  const slots = {
    BLUE_BAN: $("blue-ban-list"),
    RED_BAN: $("red-ban-list"),
    BLUE_PICK: $("blue-pick-list"),
    RED_PICK: $("red-pick-list"),
  };
  Object.values(slots).forEach((list) => list.replaceChildren());
  const order = draftOrder();
  order.forEach((entry, index) => {
    const list = slots[`${entry.team}_${entry.kind}`];
    list.appendChild(makeSlot(index, entry.kind));
  });
  [...$("blue-ban-list").children].reverse().forEach((slot) => $("blue-ban-list").appendChild(slot));
  Object.entries(slots).forEach(([key, list]) => {
    const breakIndex = key === "BLUE_BAN" ? 2 : 3;
    list.children[breakIndex]?.classList.add("draft-slot-group-break");
  });

  const completed = state.actions.filter(Boolean).length;
  const countDone = (team, kind) => state.actions.filter((entry, index) => entry && order[index].team === team && order[index].kind === kind).length;
  const blueBans = countDone("BLUE", "BAN");
  const redBans = countDone("RED", "BAN");
  const bluePicks = countDone("BLUE", "PICK");
  const redPicks = countDone("RED", "PICK");
  $("progress-label").textContent = `${completed} / ${order.length} 완료`;
  $("progress-bar").style.width = `${completed / order.length * 100}%`;
  $("blue-ban-count").textContent = `${blueBans} / 5`;
  $("red-ban-count").textContent = `${redBans} / 5`;
  $("blue-pick-count").textContent = `${bluePicks} / 5`;
  $("red-pick-count").textContent = `${redPicks} / 5`;
  $("blue-team-heading").textContent = teamName("BLUE");
  $("red-team-heading").textContent = teamName("RED");
  $("blue-pick-heading").textContent = `${teamName("BLUE")} 픽`;
  $("red-pick-heading").textContent = `${teamName("RED")} 픽`;
  $("draft-position-hint").textContent = "각 픽 카드의 포지션 아이콘을 선택하세요. 결과를 승/패로 저장하려면 팀별 5개 포지션을 모두 지정해야 합니다.";
  const next = order[currentStep()];
  const pill = $("phase-pill");
  if (next) {
    pill.textContent = `${next.team} · ${next.kind}`;
    pill.className = `phase-pill${next.team === "RED" ? " red" : ""}`;
  } else {
    pill.textContent = "DRAFT COMPLETE";
    pill.className = "phase-pill complete";
  }
}

function chooseChampion(championId) {
  clearNoBanEnterSequence();
  const step = draftSelectionStep();
  if (step === -1) {
    showToast("이 세트 밴픽이 모두 완료됐습니다. 다음 세트를 시작해 주세요.", "error");
    return;
  }
  if (!championById(championId)) {
    showToast("챔피언 정보를 확인하지 못했습니다.", "error");
    return;
  }
  if (state.actions.some((entry) => entry?.id === championId)) {
    showToast("이 챔피언은 이번 세트에서 이미 밴/픽했습니다.", "error");
    return;
  }
  const action = draftOrder()[step];
  const lane = action.kind === "PICK" ? null : getPreferredLane(championId).id;
  state.actions[step] = { id: championId, kind: action.kind, team: action.team, lane };
  state.actionHistory = state.actionHistory.filter((index) => index !== step);
  state.actionHistory.push(step);
  selectedSlotIndex = null;
  state.search = "";
  $("champion-search").value = "";
  persistState();
  renderBoard();
  renderChampions();
  maybeAutoSaveCurrentGame();
  $("champion-search").focus();
  const champion = championById(championId);
  $("live-region").textContent = `${teamName(action.team)} ${action.kind === "BAN" ? "밴" : "픽"}: ${champion.name}`;
}

function chooseNoBan() {
  clearNoBanEnterSequence();
  const step = draftSelectionStep();
  const action = draftOrder()[step];
  if (!action || action.kind !== "BAN") return;
  state.actions[step] = { id: null, kind: "BAN", team: action.team, lane: null, noBan: true };
  state.actionHistory = state.actionHistory.filter((index) => index !== step);
  state.actionHistory.push(step);
  selectedSlotIndex = null;
  state.search = "";
  $("champion-search").value = "";
  persistState();
  renderBoard();
  renderChampions();
  maybeAutoSaveCurrentGame();
  $("champion-search").focus();
}

function clearFrom(index) {
  if (!state.actions[index]) return;
  state.actions[index] = null;
  state.actionHistory = state.actionHistory.filter((actionIndex) => actionIndex !== index);
  selectedSlotIndex = null;
  persistState();
  renderBoard();
  renderChampions();
  maybeAutoSaveCurrentGame();
  showToast("선택한 슬롯을 비웠습니다.");
}

function setView(view) {
  if (view === "admin" && !authenticatedUser?.isAdmin) {
    showToast("관리자 권한이 필요합니다.", "error");
    return;
  }
  document.querySelectorAll(".view").forEach((section) => section.classList.toggle("active", section.id === `${view}-view`));
  document.querySelectorAll(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  if (view === "history") renderHistory();
  if (view === "draft-history") renderDraftHistory();
  if (view === "stats") renderStats();
  if (view === "champion-rates") renderChampionRates();
  if (view === "player-matchups") renderPlayerMatchups();
  if (view === "admin") {
    loadAdminUsers();
    if (!teamRostersLoaded) void loadTeamRosters({ notify: true });
  }
  if (sharedRecordsMode === "remote" && view !== "admin") void refreshSharedRecords({ notify: false });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadAdminUsers() {
  const status = $("admin-users-status");
  if (!authenticatedUser?.isAdmin) return;
  status.textContent = "허용된 계정 목록을 불러오는 중입니다.";
  try {
    const response = await fetch("/api/admin/users", { credentials: "same-origin", headers: { Accept: "application/json" } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `계정 목록 조회 실패 (HTTP ${response.status})`);
    if (!Array.isArray(result.emails) || !Array.isArray(result.lckClEmails)) {
      throw new Error("계정 목록 응답에 LCK CL 기본 진입 권한이 없습니다.");
    }
    if (!authenticatedUser?.isAdmin) return;
    const list = $("admin-user-list");
    list.replaceChildren();
    result.emails.forEach((email) => {
      const item = document.createElement("li");
      const address = document.createElement("span");
      address.textContent = email;
      const actions = document.createElement("div");
      actions.className = "admin-user-actions";
      const hasLckClDefault = result.lckClEmails.includes(email.toLowerCase());
      const lckClButton = document.createElement("button");
      lckClButton.type = "button";
      lckClButton.className = `button button-outline button-small admin-lck-cl-button${hasLckClDefault ? " is-enabled" : ""}`;
      lckClButton.textContent = "LCK CL";
      lckClButton.setAttribute("aria-pressed", String(hasLckClDefault));
      lckClButton.setAttribute("aria-label", `${email} 계정의 LCK CL 기본 진입 ${hasLckClDefault ? "해제" : "허용"}`);
      lckClButton.title = hasLckClDefault ? "클릭하여 LCK CL 기본 진입을 해제합니다." : "클릭하여 LCK CL 기본 진입을 허용합니다.";
      lckClButton.addEventListener("click", () => updateLckClDefault(email, !hasLckClDefault));
      actions.appendChild(lckClButton);
      if (email !== result.admin) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button button-outline button-small";
        remove.textContent = "접근 해제";
        remove.addEventListener("click", () => updateAllowedUser(email, "DELETE"));
        actions.appendChild(remove);
      } else {
        const role = document.createElement("span");
        role.className = "admin-role";
        role.textContent = "기본 관리자";
        actions.appendChild(role);
      }
      item.append(address, actions);
      list.appendChild(item);
    });
    status.textContent = `${result.emails.length}개 Google 계정에 접근 권한이 있습니다.`;
  } catch (error) {
    console.error("Could not load the admin user list.", error);
    status.textContent = error.message || "허용 계정 목록을 불러오지 못했습니다.";
  }
}

function renderAdminRosterTeamOptions() {
  const league = $("admin-roster-league").value;
  const names = new Set((LEAGUE_TEAM_DIRECTORY[league] || []).map((team) => team.code));
  Object.entries(registeredTeamRosters).forEach(([key, roster]) => {
    if (key.startsWith(`${league}|`) && typeof roster?.team === "string" && roster.team.trim()) {
      names.add(roster.team.trim());
    }
  });
  $("admin-roster-team-options").replaceChildren(...[...names]
    .sort((a, b) => a.localeCompare(b, "ko"))
    .map((name) => new Option(name, name)));
}

function renderAdminRosterFields() {
  const container = $("admin-roster-fields");
  const league = $("admin-roster-league").value;
  const team = $("admin-roster-team").value.trim();
  if (!team) {
    container.replaceChildren();
    return;
  }
  const roster = registeredTeamRosters[registeredTeamRosterKey(team, league)] || {};
  const positionLabels = { TOP: "TOP", JUNGLE: "JUG", MID: "MID", ADC: "BOT", SUPPORT: "SUP" };
  container.replaceChildren(...LANES.map((lane) => {
    const label = document.createElement("label");
    label.className = "team-roster-admin-field";
    const title = document.createElement("span");
    title.textContent = `${lane.label} (${positionLabels[lane.id]})`;
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 3_000;
    input.autocomplete = "off";
    input.placeholder = "선수1, 선수2";
    input.dataset.rosterLane = lane.id;
    input.value = Array.isArray(roster[lane.id]) ? roster[lane.id].join(", ") : "";
    label.append(title, input);
    return label;
  }));
}

function renderAdminRosterEditor() {
  renderAdminRosterTeamOptions();
  renderAdminRosterFields();
}

async function loadTeamRosters({ notify = false } = {}) {
  if (!authenticatedUser) return;
  const status = $("admin-roster-status");
  status.textContent = "공유 선수 목록을 불러오는 중입니다.";
  try {
    const response = await fetch("/api/admin/rosters", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `선수 목록 조회 실패 (HTTP ${response.status})`);
    if (!result.teams || typeof result.teams !== "object" || Array.isArray(result.teams)) {
      throw new Error("선수 목록 응답 형식이 올바르지 않습니다.");
    }
    registeredTeamRosters = result.teams;
    teamRostersLoaded = true;
    reconcileTeamRosterSelections();
    status.textContent = "공유 선수 목록을 불러왔습니다.";
    renderAdminRosterEditor();
    updateTeamChoices();
  } catch (error) {
    console.error("Could not load shared team rosters.", error);
    status.textContent = error.message || "공유 선수 목록을 불러오지 못했습니다.";
    if (notify) showToast(status.textContent, "error", 5500);
  }
}

async function saveAdminTeamRoster(event) {
  event.preventDefault();
  const status = $("admin-roster-status");
  const league = $("admin-roster-league").value;
  const team = $("admin-roster-team").value.trim();
  const players = {};
  $("admin-roster-fields").querySelectorAll("[data-roster-lane]").forEach((input) => {
    players[input.dataset.rosterLane] = [...new Set(input.value.split(",").map((name) => name.trim()).filter(Boolean))];
  });
  status.textContent = "선수 목록을 저장하는 중입니다.";
  try {
    const response = await fetch("/api/admin/rosters", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ league, team, players }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `선수 목록 저장 실패 (HTTP ${response.status})`);
    if (typeof result.key !== "string" || !result.roster || typeof result.roster !== "object") {
      throw new Error("선수 목록 저장 응답 형식이 올바르지 않습니다.");
    }
    registeredTeamRosters[result.key] = result.roster;
    teamRostersLoaded = true;
    reconcileTeamRosterSelections();
    status.textContent = `${team} 선수 목록을 저장했습니다.`;
    renderAdminRosterEditor();
    updateTeamChoices();
  } catch (error) {
    console.error("Could not save shared team rosters.", error);
    status.textContent = error.message || "선수 목록을 저장하지 못했습니다.";
    showToast(status.textContent, "error", 5500);
  }
}

async function updateAllowedUser(email, method) {
  try {
    const response = await fetch("/api/admin/users", {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `계정 권한 변경 실패 (HTTP ${response.status})`);
    $("admin-user-email").value = "";
    await loadAdminUsers();
    showToast(method === "POST" ? "Google 계정 접근을 허용했습니다." : "Google 계정 접근을 해제했습니다.");
  } catch (error) {
    console.error("Could not update the allowed user list.", error);
    showToast(error.message || "Google 계정 권한을 변경하지 못했습니다.", "error", 5500);
  }
}

async function updateLckClDefault(email, enabled) {
  try {
    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, lckClEnabled: enabled }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `기본 진입 모드 변경 실패 (HTTP ${response.status})`);
    await loadAdminUsers();
    showToast(`${email} 계정의 기본 진입 모드를 ${enabled ? "LCK CL" : "LCK"}로 설정했습니다.`);
  } catch (error) {
    console.error("Could not update the user's default league mode.", error);
    showToast(error.message || "기본 진입 모드를 변경하지 못했습니다.", "error", 5500);
  }
}

function syncMetadataFromForm(attemptAutoSave = true) {
  state.date = $("match-date").value;
  state.patchVersion = $("patch-version").value.trim();
  state.gamePatches = { ...state.gamePatches };
  linkedPatchGames(state.gameNumber).forEach((game) => {
    state.gamePatches[String(game)] = state.patchVersion;
  });
  state.ourTeam = $("our-team").value.trim();
  state.opponentTeam = $("opponent-team").value.trim();
  state.matchOpponentTeams[String(matchStartGame(state.gameNumber))] = state.opponentTeam;
  state.blueTeam = $("blue-team").value;
  state.firstPick = $("first-pick").value;
  state.result = $("match-result").value;
  state.notes = $("scrim-notes").value;
  const order = draftOrder();
  state.actions = state.actions.map((entry, index) => entry ? {
    ...entry,
    kind: order[index].kind,
    team: order[index].team,
  } : null);
  $("blue-team").querySelector('option[value="OUR"]').textContent = state.ourTeam;
  $("blue-team").querySelector('option[value="OPPONENT"]').textContent = state.opponentTeam || "상대 팀";
  $("red-team-display").textContent = teamName("RED");
  updateRequiredFieldIndicators();
  const persisted = persistState();
  renderBoard();
  if (persisted && attemptAutoSave) maybeAutoSaveCurrentGame();
}

function updateTeamChoices() {
  const input = $("opponent-team");
  const list = $("opponent-team-options");
  state.ourTeam = displayTeamName(state.ourTeam, state.leagueMode);
  state.opponentTeam = displayTeamName(state.opponentTeam, state.leagueMode);
  $("our-team").value = state.ourTeam;
  const current = input.value.trim();
  const knownTeams = new Set(state.records.filter((record) => recordMatchesLeagueMode(record))
    .map((record) => record.opponentTeam)
    .filter((name) => name && name !== state.ourTeam && name !== "우리 팀" && name !== "상대 팀"));
  const leagueTeams = (LEAGUE_TEAM_DIRECTORY[state.leagueMode] || []).map((team) => team.code);
  const registeredTeams = Object.entries(registeredTeamRosters)
    .filter(([key]) => key.startsWith(`${state.leagueMode}|`))
    .map(([key, roster]) => {
      const storedTeam = typeof roster?.team === "string" && roster.team.trim()
        ? roster.team
        : key.slice(state.leagueMode.length + 1);
      return displayTeamName(storedTeam, state.leagueMode);
    });
  const names = new Set([...leagueTeams, ...registeredTeams, ...knownTeams, current]
    .filter((name) => name && name !== state.ourTeam && name !== "우리 팀" && name !== "상대 팀"));
  list.replaceChildren(...[...names].sort((a, b) => a.localeCompare(b, "ko")).map((name) => {
    const option = document.createElement("option");
    option.value = name;
    return option;
  }));
  $("blue-team").querySelector('option[value="OUR"]').textContent = state.ourTeam;
  $("blue-team").querySelector('option[value="OPPONENT"]').textContent = state.opponentTeam || "상대 팀";
  $("red-team-display").textContent = teamName("RED");
  renderPlayerRosterAssignments();
}

function rosterCandidatesForTeam(teamName, lane, leagueMode = state.leagueMode) {
  return [...new Set(registeredPlayersForTeamLane(teamName, lane, leagueMode))]
    .sort((a, b) => a.localeCompare(b, "ko"));
}

function renderPlayerRosterAssignments() {
  const body = $("player-roster-rows");
  if (!body) return;
  const teamNames = [
    { side: "OUR", name: $("our-team").value.trim() || DEFAULT_TEAM_BY_LEAGUE[state.leagueMode] },
    { side: "OPPONENT", name: $("opponent-team").value.trim() || "상대 팀" },
  ];
  $("player-roster-our-heading").textContent = `${displayTeamName(teamNames[0].name, state.leagueMode)} 선수`;
  $("player-roster-opponent-heading").textContent = `${displayTeamName(teamNames[1].name, state.leagueMode)} 선수`;
  body.replaceChildren(...LANES.map((lane) => {
    const row = document.createElement("tr");
    const position = document.createElement("th");
    position.scope = "row";
    position.textContent = lane.label;
    row.appendChild(position);
    teamNames.forEach(({ side, name }) => {
      const cell = document.createElement("td");
      const input = document.createElement("input");
      const listId = `roster-candidates-${side}-${lane.id}`;
      const rosterKey = teamRosterKey(name, lane.id);
      input.type = "text";
      input.className = "player-roster-input";
      input.autocomplete = "off";
      input.setAttribute("list", listId);
      input.setAttribute("aria-label", `${displayTeamName(name, state.leagueMode)} ${lane.label} 선수`);
      input.value = playerForTeamLane(name, lane.id);
      input.dataset.rosterKey = rosterKey;
      input.addEventListener("input", () => {
        const value = input.value.trim();
        if (value) state.teamRosters[rosterKey] = value;
        else delete state.teamRosters[rosterKey];
        persistState();
      });
      const suggestions = document.createElement("datalist");
      suggestions.id = listId;
      rosterCandidatesForTeam(name, lane.id).forEach((player) => {
        const option = document.createElement("option");
        option.value = player;
        suggestions.appendChild(option);
      });
      cell.append(input, suggestions);
      row.appendChild(cell);
    });
    return row;
  }));
}

function renderLeagueModeButtons() {
  document.querySelectorAll("[data-league-mode]").forEach((button) => {
    const active = button.dataset.leagueMode === state.leagueMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function setChampionListViewMode(mode) {
  if (!["CARDS", "TEXT"].includes(mode) || championListViewMode === mode) return;
  championListViewMode = mode;
  document.querySelectorAll("[data-champion-view-mode]").forEach((button) => {
    const active = button.dataset.championViewMode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  renderChampions();
}

function setLeagueMode(leagueMode) {
  if (!["LCK", "LCK CL"].includes(leagueMode) || state.leagueMode === leagueMode) return;
  persistState();
  captureLeagueDraft();
  state.leagueMode = leagueMode;
  restoreLeagueDraft(leagueMode);
  draftHistoryFilter = "ALL";
  draftHistoryVisibleCount = 60;
  $("match-date").value = state.date;
  $("patch-version").value = state.patchVersion;
  $("our-team").value = state.ourTeam;
  $("opponent-team").value = state.opponentTeam;
  $("scrim-notes").value = state.notes || "";
  $("blue-team").value = state.blueTeam;
  $("first-pick").value = state.firstPick;
  $("match-result").value = state.result;
  $("blue-team").querySelector('option[value="OUR"]').textContent = state.ourTeam;
  $("blue-team").querySelector('option[value="OPPONENT"]').textContent = state.opponentTeam || "상대 팀";
  renderLeagueModeButtons();
  updateTeamChoices();
  updateGameLabel();
  updateRequiredFieldIndicators();
  persistState();
  renderBoard();
  renderChampions();
  renderRecordViews();
}

function updateGameLabel() {
  $("game-number-label").textContent = `GAME ${state.gameNumber}`;
  $("previous-game").disabled = state.gameNumber <= 1;
  $("previous-game").style.opacity = state.gameNumber <= 1 ? ".42" : "1";
  $("previous-game").style.cursor = state.gameNumber <= 1 ? "not-allowed" : "pointer";
}

function hasCompletePositions(actions = state.actions) {
  const picksByTeam = { BLUE: [], RED: [] };
  actions.forEach((entry) => {
    if (entry?.kind === "PICK" && (entry.team === "BLUE" || entry.team === "RED")) picksByTeam[entry.team].push(entry);
  });
  return Object.values(picksByTeam).every((picks) => {
    const positions = picks.map((entry) => entry.lane);
    return positions.length === LANES.length
      && positions.every((position) => LANES.some((lane) => lane.id === position))
      && new Set(positions).size === LANES.length;
  });
}

function gameRecordReadinessIssues(gameNumber, actions, metadata = metadataForGame(gameNumber)) {
  const issues = [];
  const gameKey = String(gameNumber);
  const patchVersion = state.gamePatches[gameKey] || (gameNumber === state.gameNumber ? state.patchVersion : "");
  const opponentTeam = opponentTeamForGame(gameNumber);
  const picks = (Array.isArray(actions) ? actions : []).filter((entry) => entry?.kind === "PICK" && entry.id);
  const bluePicks = picks.filter((entry) => entry.team === "BLUE").length;
  const redPicks = picks.filter((entry) => entry.team === "RED").length;
  const assignedPositions = picks.filter((entry) => LANES.some((lane) => lane.id === entry.lane)).length;

  if (!state.ourTeam.trim()) issues.push("우리 팀");
  if (!patchVersion.trim()) issues.push("패치 버전");
  if (!opponentTeam.trim()) issues.push("상대 팀");
  if (metadata.blueTeam === "미정") issues.push("블루팀");
  if (metadata.firstPick === "미정") issues.push("블루팀 선후픽");
  if (picks.length !== 10 || bluePicks !== 5 || redPicks !== 5) {
    issues.push(`챔피언 픽 카드 10장 (현재 ${picks.length}/10, 블루 ${bluePicks}/5·레드 ${redPicks}/5)`);
  }
  if (!hasCompletePositions(Array.isArray(actions) ? actions : [])) {
    issues.push(`픽 카드 포지션 10개 (현재 ${assignedPositions}/10, 팀별 중복 없이 지정)`);
  }
  return issues;
}

function validateGameRecordReadiness(gameNumber, actions, metadata = metadataForGame(gameNumber)) {
  const issues = gameRecordReadinessIssues(gameNumber, actions, metadata);
  if (!issues.length) return true;
  window.alert(`GAME ${gameNumber}: 결과를 저장할 수 없습니다. 아래 항목을 먼저 설정해 주세요.\n\n${issues.map((issue) => `• ${issue}`).join("\n")}`);
  return false;
}

function changeGame(delta) {
  const next = state.gameNumber + delta;
  if (next < 1) return;
  syncMetadataFromForm(false);
  if (delta > 0 && (state.result === "승" || state.result === "패")
      && !validateGameRecordReadiness(state.gameNumber, state.actions, currentMetadataFromForm())) return;
  const currentGameKey = String(state.gameNumber);
  state.gameMetadata[currentGameKey] = currentMetadataFromForm();
  const savedCurrentGame = state.actions.map((entry) => entry ? { ...entry } : null);
  state.gameDrafts[String(state.gameNumber)] = savedCurrentGame;
  state.gameDraftHistory[String(state.gameNumber)] = [...state.actionHistory];
  state.gameResults[String(state.gameNumber)] = state.result;
  const firstGameInMatch = Math.floor((next - 1) / 3) * 3 + 1;
  const earlierDrafts = Object.entries(state.gameDrafts)
    .filter(([game]) => Number(game) >= firstGameInMatch && Number(game) < next)
    .flatMap(([, actions]) => Array.isArray(actions) ? actions.filter((entry) => entry?.kind === "PICK").map((entry) => entry.id) : []);
  state.seriesUsed[String(next)] = [...new Set(earlierDrafts)];
  state.gameNumber = next;
  state.patchVersion = state.gamePatches[String(next)] || "";
  $("patch-version").value = state.patchVersion;
  const nextMatchKey = String(matchStartGame(next));
  state.opponentTeam = state.matchOpponentTeams[nextMatchKey] || "";
  $("opponent-team").value = state.opponentTeam;
  selectedSlotIndex = null;
  const savedNextGame = state.gameDrafts[String(next)];
  state.actions = Array.isArray(savedNextGame) && savedNextGame.length === 20
    ? savedNextGame.map((entry) => entry ? { ...entry } : null)
    : Array(20).fill(null);
  state.actionHistory = Array.isArray(state.gameDraftHistory[String(next)])
    ? state.gameDraftHistory[String(next)].filter((index) => state.actions[index])
    : state.actions.flatMap((entry, index) => entry ? [index] : []);
  const nextMetadata = metadataForGame(next);
  state.blueTeam = nextMetadata.blueTeam;
  state.firstPick = nextMetadata.firstPick;
  state.result = nextMetadata.result;
  state.gameResults[String(next)] = state.result;
  $("blue-team").value = state.blueTeam;
  $("first-pick").value = state.firstPick;
  $("match-result").value = state.result;
  updateRequiredFieldIndicators();
  updateTeamChoices();
  updateGameLabel();
  const statePersisted = persistState();
  renderBoard();
  renderChampions();
  if (statePersisted) {
    showToast(`GAME ${next} · 앞 세트 픽 챔피언이 피어리스 처리되었습니다.`);
  }
}

function startNewSeries({
  notify = true,
  scrimDateKey = getScrimDateKey(),
  clearLeagueDrafts = false,
} = {}) {
  state.gameNumber = 1;
  state.seriesId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  selectedSlotIndex = null;
  state.gameDrafts = {};
  state.gameDraftHistory = {};
  state.gamePatches = {};
  state.matchOpponentTeams = {};
  state.gameMetadata = {};
  state.actionHistory = [];
  state.seriesUsed = {};
  state.gameResults = {};
  state.editingScrimIds = {};
  state.notes = "";
  state.actions = Array(20).fill(null);
  state.patchVersion = "";
  state.opponentTeam = "";
  state.blueTeam = "미정";
  state.firstPick = "미정";
  state.result = "미정";
  state.matchType = "스크림";
  state.league = "";
  state.date = scrimDateKey;
  state.lastScrimDateKey = scrimDateKey;
  if (clearLeagueDrafts) state.leagueDrafts = {};
  updateTeamChoices();
  $("blue-team").value = state.blueTeam;
  $("first-pick").value = state.firstPick;
  $("match-result").value = "미정";
  $("scrim-notes").value = "";
  $("patch-version").value = "";
  $("match-date").value = state.date;
  $("opponent-team").value = state.opponentTeam;
  updateRequiredFieldIndicators();
  updateGameLabel();
  updateTeamChoices();
  persistState();
  renderBoard();
  renderChampions();
  if (notify) showToast("새 스크림을 시작했습니다. 저장된 기록은 보존됩니다.");
}

function checkScrimDate() {
  const currentScrimDateKey = getScrimDateKey();
  if (state.lastScrimDateKey === currentScrimDateKey) return false;
  startNewSeries({ notify: false, scrimDateKey: currentScrimDateKey, clearLeagueDrafts: true });
  return true;
}

function clearScrimDateRolloverTimer() {
  if (scrimRolloverTimerId === null) return;
  window.clearTimeout(scrimRolloverTimerId);
  scrimRolloverTimerId = null;
}

function scheduleScrimDateRollover() {
  clearScrimDateRolloverTimer();
  const now = new Date();
  const delay = Math.max(100, nextScrimDateBoundary(now) - now.getTime() + 100);
  scrimRolloverTimerId = window.setTimeout(() => {
    scrimRolloverTimerId = null;
    checkScrimDate();
    scheduleScrimDateRollover();
  }, delay);
}

function ensureSeriesId() {
  if (!state.seriesId) state.seriesId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return state.seriesId;
}

function buildRecord(gameNumber, actions, metadata) {
  const gameKey = String(gameNumber);
  const gameMetadata = normalizeGameMetadata(metadata);
  const seriesId = ensureSeriesId();
  const existingRecords = state.records.filter((record) => record.seriesId === seriesId
    && Number(record.gameNumber || 1) === gameNumber
    && recordMatchesLeagueMode(record, state.leagueMode));
  const editedRecord = state.editingScrimIds?.[gameKey]
    ? state.records.find((record) => record.id === state.editingScrimIds[gameKey])
    : null;
  const existing = editedRecord || existingRecords.find((record) => record.sheetsUpdatedRange) || existingRecords[0];
  const blueIsOurs = gameMetadata.blueTeam !== "OPPONENT";
  const opponentTeam = opponentTeamForGame(gameNumber) || "상대 팀";
  const blueTeamName = blueIsOurs ? state.ourTeam || "우리 팀" : opponentTeam;
  const redTeamName = blueIsOurs ? opponentTeam : state.ourTeam || "우리 팀";
  return {
    id: state.editingScrimIds?.[gameKey] || existing?.id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    savedAt: new Date().toISOString(),
    date: state.date,
    patchVersion: state.gamePatches[gameKey] || (gameNumber === state.gameNumber ? state.patchVersion : ""),
    gameNumber,
    seriesId: existing && !existing.seriesId ? "" : seriesId,
    ourTeam: state.ourTeam || "우리 팀",
    opponentTeam,
    blueTeam: gameMetadata.blueTeam,
    blueTeamName,
    redTeamName,
    firstPick: gameMetadata.firstPick,
    redFirstPick: gameMetadata.firstPick === "후픽" ? "선픽" : "후픽",
    blueSide: gameMetadata.blueTeam,
    matchType: state.matchType,
    league: scrimLeagueForTier(state.leagueMode),
    leagueTier: state.leagueMode,
    result: gameMetadata.result,
    notes: state.notes || "",
    actions: actions.map((entry) => {
      if (!entry) return null;
      const copy = { ...entry };
      if (copy.kind === "PICK" && copy.lane) {
        const team = copy.team === "BLUE" ? blueTeamName : redTeamName;
        const player = playerForTeamLane(team, copy.lane);
        if (player) copy.player = player;
      }
      return copy;
    }),
    seriesUsed: [...(state.seriesUsed[gameKey] || [])],
    sheetsSynced: false,
    sheetsUpdatedRange: existing?.sheetsUpdatedRange || "",
  };
}

function upsertDraftRecord(gameNumber, actions, metadata) {
  const record = buildRecord(gameNumber, actions, metadata);
  const editedRecord = state.editingScrimIds?.[String(gameNumber)]
    ? state.records.find((saved) => saved.id === state.editingScrimIds[String(gameNumber)])
    : null;
  const existingRecords = state.records.filter((saved) => saved.seriesId === record.seriesId
    && Number(saved.gameNumber || 1) === gameNumber
    && recordMatchesLeagueMode(saved, record.leagueTier));
  const existing = editedRecord || existingRecords.find((saved) => saved.sheetsUpdatedRange) || existingRecords[0];
  if (existing) {
    const index = state.records.indexOf(existing);
    state.records = state.records.filter((saved) => saved.id !== existing.id && (
      !record.seriesId
      || saved.seriesId !== record.seriesId
      || Number(saved.gameNumber || 1) !== gameNumber
      || !recordMatchesLeagueMode(saved, record.leagueTier)
    ));
    state.records.splice(Math.min(index, state.records.length), 0, { ...existing, ...record });
  } else {
    state.records.unshift(record);
  }
  state.records = state.records.slice(0, 500);
  return record;
}

function renderSavedRecords() {
  renderHistory();
  renderDraftHistory();
  updateTeamChoices();
}

function maybeAutoSaveCurrentGame(showSavedNotice = false) {
  if (state.result !== "승" && state.result !== "패") return false;
  if (sharedRecordsMode === "pending" || sharedRecordsMode === "unavailable") {
    showToast("공용 시트 연결을 확인할 수 없어 기록을 저장하지 않았습니다.", "error", 6000);
    return false;
  }
  const metadata = currentMetadataFromForm();
  const issues = gameRecordReadinessIssues(state.gameNumber, state.actions, metadata);
  if (issues.length) return false;

  const seriesId = ensureSeriesId();
  const editingId = state.editingScrimIds?.[String(state.gameNumber)];
  const hadRecord = Boolean(editingId && state.records.some((record) => record.id === editingId))
    || state.records.some((record) => record.seriesId === seriesId
      && Number(record.gameNumber || 1) === state.gameNumber);
  const previousRecords = [...state.records];
  const record = upsertDraftRecord(state.gameNumber, state.actions, metadata);
  const persisted = persistState();
  if (!persisted && sharedRecordsMode !== "remote") {
    state.records = previousRecords;
    return false;
  }
  renderSavedRecords();
  const showNotice = showSavedNotice || !hadRecord;
  if (sharedRecordsMode === "remote") {
    $("saved-indicator").textContent = "공용 시트 저장 중";
    void saveRecordToSharedDb(record.id).then(() => {
      $("saved-indicator").innerHTML = '<span class="save-check">✓</span> 자동 저장됨';
      if (showNotice) showToast(`GAME ${state.gameNumber} 결과를 공용 기록에 저장했습니다.`);
    }).catch((error) => {
      state.records = previousRecords;
      persistState();
      renderRecordViews();
      $("saved-indicator").textContent = "공용 저장 실패";
      showToast(`공용 시트 저장 실패: ${error.message}`, "error", 6500);
    });
  } else if (showNotice) {
    showToast(`GAME ${state.gameNumber} 결과를 기준으로 기록을 자동 저장했습니다.`);
  }
  return true;
}

function formatActionList(record, kind) {
  return record.actions
    .filter((entry) => entry?.kind === kind)
    .map((entry) => entry.noBan ? "노밴" : championById(entry.id)?.name || entry.id)
    .join(", ") || "—";
}

function bluePickRole(record) {
  if (record.blueSide || record.blueTeamName) return record.firstPick || "선픽";
  const blueIsOurs = record.blueTeam !== "상대 팀" && record.blueTeam !== "OPPONENT";
  if (blueIsOurs) return record.firstPick || "선픽";
  return record.firstPick === "선픽" ? "후픽" : "선픽";
}

function redPickRole(record) {
  return record.redFirstPick || (bluePickRole(record) === "선픽" ? "후픽" : "선픽");
}

function pickRoleForTeam(record, teamName) {
  if (!teamName) return bluePickRole(record);
  if (teamName === record.blueTeamName) return bluePickRole(record);
  if (teamName === record.redTeamName) return redPickRole(record);
  return null;
}

async function sharedRecordsRequest(method = "GET", payload = null, query = "") {
  const response = await fetch(`/api/scrims${query}`, {
    method,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.code === SHARED_RECORDS_QUOTA_ERROR_CODE
      ? SHARED_RECORDS_QUOTA_ERROR_MESSAGE
      : result.error || `공용 기록 요청 실패 (HTTP ${response.status})`);
    error.status = response.status;
    error.code = result.code;
    if (error.code === SHARED_RECORDS_QUOTA_ERROR_CODE) {
      sharedRecordsFetchedAt = 0;
      sharedRecordsRetryAfter = Date.now() + SHARED_RECORDS_CACHE_TTL;
    }
    throw error;
  }
  if (method !== "GET") {
    sharedRecordsFetchedAt = 0;
    sharedRecordsRetryAfter = 0;
  }
  return result;
}

function updateSharedRecordsStatus(message) {
  const status = $("shared-records-status");
  if (status) status.textContent = message;
}

function renderRecordViews() {
  renderSavedRecords();
  renderStats();
  renderChampionRates();
  renderPlayerMatchups();
}

function normalizeLocalRecord(record) {
  const tier = leagueModeForRecord(record);
  const isScrim = record.matchType === "스크림" || !record.source;
  return {
    ...record,
    ourTeam: displayTeamName(record.ourTeam, tier),
    opponentTeam: displayTeamName(record.opponentTeam, tier),
    blueTeamName: displayTeamName(record.blueTeamName, tier),
    redTeamName: displayTeamName(record.redTeamName, tier),
    leagueTier: tier,
    league: isScrim ? scrimLeagueForTier(tier) : record.league || scrimLeagueForTier(tier),
    notes: typeof record.notes === "string"
      ? record.notes
      : typeof record.memo === "string" ? record.memo : typeof record.note === "string" ? record.note : "",
    actions: Array.isArray(record.actions) ? record.actions : Array(20).fill(null),
  };
}

async function refreshSharedRecords({ notify = true, force = false } = {}) {
  if (sharedRecordsRefresh) return sharedRecordsRefresh;
  const now = Date.now();
  if (!force && now < sharedRecordsRetryAfter) return false;
  if (!force && sharedRecordsMode === "remote" && now - sharedRecordsFetchedAt < SHARED_RECORDS_CACHE_TTL) return true;
  sharedRecordsRefresh = (async () => {
    if (location.protocol === "file:") {
      sharedRecordsMode = "local";
      updateSharedRecordsStatus("로컬 미리보기에서는 브라우저 기록을 사용합니다.");
      return false;
    }
    try {
      let result = await sharedRecordsRequest();
      if (!Array.isArray(result.records)) throw new Error("공용 기록 응답 형식이 올바르지 않습니다.");
      let remoteRecords = result.records;
      const remoteIds = new Set(remoteRecords.map((record) => record.id));
      const missingLocalRecords = legacyRecordsToMigrate
        .map(normalizeLocalRecord)
        .filter((record) => record.id && !remoteIds.has(record.id));
      for (let index = 0; index < missingLocalRecords.length; index += 50) {
        await sharedRecordsRequest("POST", { records: missingLocalRecords.slice(index, index + 50) });
      }
      if (missingLocalRecords.length) {
        result = await sharedRecordsRequest();
        if (!Array.isArray(result.records)) throw new Error("공용 기록 응답 형식이 올바르지 않습니다.");
        remoteRecords = result.records;
      }
      state.records = remoteRecords.map(normalizeLocalRecord);
      state.historyUndo = [];
      legacyRecordsToMigrate = [];
      sharedRecordsMode = "remote";
      sharedRecordsFetchedAt = Date.now();
      sharedRecordsRetryAfter = 0;
      persistState();
      updateSharedRecordsStatus(`공용 Drafts 연결됨 · ${state.records.length.toLocaleString("ko-KR")}세트`);
      renderRecordViews();
      return true;
    } catch (error) {
      if (error.status === 404 && ["localhost", "127.0.0.1"].includes(location.hostname)) {
        sharedRecordsMode = "local";
        updateSharedRecordsStatus("로컬 미리보기 · 공용 시트 API 없음");
        return false;
      }
      sharedRecordsMode = "unavailable";
      if (error.code === SHARED_RECORDS_QUOTA_ERROR_CODE) {
        sharedRecordsRetryAfter = Date.now() + SHARED_RECORDS_CACHE_TTL;
        updateSharedRecordsStatus(SHARED_RECORDS_QUOTA_ERROR_MESSAGE);
      } else {
        updateSharedRecordsStatus(`공용 Drafts 연결 실패 · ${error.message}`);
      }
      console.error("Could not load shared scrim records.", error);
      if (notify) {
        const message = error.code === SHARED_RECORDS_QUOTA_ERROR_CODE
          ? SHARED_RECORDS_QUOTA_ERROR_MESSAGE
          : `공용 기록을 불러오지 못했습니다: ${error.message}`;
        showToast(message, "error", 6500);
      }
      return false;
    }
  })().finally(() => { sharedRecordsRefresh = null; });
  return sharedRecordsRefresh;
}

function saveRecordToSharedDb(recordId) {
  const recordToSave = state.records.find((entry) => entry.id === recordId);
  if (!recordToSave) return Promise.reject(new Error("저장할 세트 기록을 찾지 못했습니다."));
  const save = async () => {
    if (sharedRecordsMode === "local") return recordToSave;
    if (sharedRecordsMode !== "remote") throw new Error("공용 시트 연결을 확인한 뒤 다시 저장해 주세요.");
    const result = await sharedRecordsRequest("POST", { record: normalizeLocalRecord(recordToSave) });
    const savedRecord = result.records?.[0] ? normalizeLocalRecord(result.records[0]) : null;
    if (!savedRecord || savedRecord.id !== recordId) throw new Error("공용 시트가 올바른 저장 결과를 반환하지 않았습니다.");
    const index = state.records.findIndex((entry) => entry.id === recordId);
    if (index >= 0) state.records[index] = savedRecord;
    else state.records.unshift(savedRecord);
    persistState();
    renderSavedRecords();
    renderStats();
    renderChampionRates();
    renderPlayerMatchups();
    updateSharedRecordsStatus(`공용 Drafts 연결됨 · ${state.records.length.toLocaleString("ko-KR")}세트`);
    return savedRecord;
  };
  const queued = sharedRecordWriteQueue.then(save);
  sharedRecordWriteQueue = queued.catch(() => {});
  return queued;
}

function saveRecordsToSharedDb(recordIds) {
  const uniqueIds = [...new Set(recordIds)];
  const recordsToSave = uniqueIds
    .map((id) => state.records.find((record) => record.id === id))
    .filter(Boolean)
    .map(normalizeLocalRecord);
  const save = async () => {
    if (sharedRecordsMode === "local") return [];
    if (sharedRecordsMode !== "remote") throw new Error("공용 시트 연결을 확인한 뒤 다시 저장해 주세요.");
    if (recordsToSave.length !== uniqueIds.length) throw new Error("공용 시트에 저장할 가져온 기록을 찾지 못했습니다.");
    const savedRecords = [];
    for (let index = 0; index < recordsToSave.length; index += 100) {
      const batch = recordsToSave.slice(index, index + 100);
      const result = await sharedRecordsRequest("POST", { records: batch });
      const expectedIds = new Set(batch.map((record) => record.id));
      if (!Array.isArray(result.records) || result.records.length !== batch.length
        || result.records.some((record) => !expectedIds.has(record.id))
        || new Set(result.records.map((record) => record.id)).size !== batch.length) {
        throw new Error("공용 시트가 전체 저장 결과를 반환하지 않았습니다.");
      }
      savedRecords.push(...result.records.map(normalizeLocalRecord));
    }
    const savedById = new Map(savedRecords.map((record) => [record.id, record]));
    const presentIds = new Set(state.records.map((record) => record.id));
    state.records = [
      ...savedRecords.filter((record) => !presentIds.has(record.id)),
      ...state.records.map((record) => savedById.get(record.id) || record),
    ];
    persistState();
    renderRecordViews();
    updateSharedRecordsStatus(`공용 Drafts 연결됨 · ${state.records.length.toLocaleString("ko-KR")}세트`);
    return savedRecords;
  };
  const queued = sharedRecordWriteQueue.then(save);
  sharedRecordWriteQueue = queued.catch(() => {});
  return queued;
}

async function deleteRecordFromSharedDb(recordId) {
  const remove = async () => {
    if (sharedRecordsMode !== "remote") {
      if (sharedRecordsMode === "local") return true;
      throw new Error("공용 시트 연결을 확인한 뒤 다시 삭제해 주세요.");
    }
    await sharedRecordsRequest("DELETE", null, `?id=${encodeURIComponent(recordId)}`);
    return true;
  };
  const queued = sharedRecordWriteQueue.then(remove);
  sharedRecordWriteQueue = queued.catch(() => {});
  return queued;
}

function openSettings() {
  updateSettingsAuthStatus();
  $("settings-modal").hidden = false;
  $("settings-account-button").focus();
}

function writePoolEditor(pools) {
  POOL_LANE_IDS.forEach((laneId) => {
    const names = (pools[laneId] || []).map((id) => championById(id)?.name).filter(Boolean);
    $(`pool-${laneId.toLowerCase()}`).value = names.join(", ");
  });
  const total = new Set(POOL_LANE_IDS.flatMap((laneId) => pools[laneId] || [])).size;
  $("roster-count-note").textContent = `${total}명의 챔피언이 포지션 리스트에 포함됩니다.`;
}

function openRosterEditor() {
  if (!championList.length) {
    showToast("챔피언 정보를 불러온 뒤 목록을 편집할 수 있습니다.", "error");
    return;
  }
  $("pool-editor-league").textContent = state.leagueMode;
  writePoolEditor(Object.fromEntries(POOL_LANE_IDS.map((laneId) => [laneId, poolForLane(laneId)])));
  $("roster-modal").hidden = false;
  $("pool-top").focus();
}

function closeRosterEditor() {
  $("roster-modal").hidden = true;
  $("roster-edit-button").focus();
}

function applyChampionPools() {
  const pools = {};
  const unknownNames = [];
  POOL_LANE_IDS.forEach((laneId) => {
    const value = $(`pool-${laneId.toLowerCase()}`).value;
    const names = value.split(/[,，\n\r]+/).map((name) => name.trim()).filter(Boolean);
    pools[laneId] = [...new Set(names.map((name) => {
      const champion = resolveChampionByNameOrAlias(name);
      if (!champion) unknownNames.push(name);
      return champion?.id;
    }).filter(Boolean))];
  });
  if (unknownNames.length) {
    showToast(`목록에서 찾지 못한 챔피언: ${[...new Set(unknownNames)].join(", ")}`, "error", 6000);
    return;
  }
  state.pools = {
    ...(state.pools || {}),
    [state.leagueMode]: pools,
  };
  persistState();
  renderChampions();
  closeRosterEditor();
  showToast(`${state.leagueMode} 챔피언 리스트를 저장했습니다.`);
}

function openTemporaryChampionModal() {
  if (!authenticatedUser?.isAdmin) {
    showToast("관리자 권한이 필요합니다.", "error");
    return;
  }
  $("temporary-champion-name").value = "";
  $("temporary-champion-modal").hidden = false;
  $("temporary-champion-name").focus();
}

function closeTemporaryChampionModal() {
  $("temporary-champion-modal").hidden = true;
  if (authenticatedUser?.isAdmin) $("temporary-champion-add-button").focus();
  else $("champion-search").focus();
}

function registerTemporaryChampion() {
  if (!authenticatedUser?.isAdmin) {
    showToast("관리자 권한이 필요합니다.", "error");
    return;
  }
  const name = $("temporary-champion-name").value.trim();
  if (!name) {
    showToast("챔피언 이름을 입력해 주세요.", "error");
    $("temporary-champion-name").focus();
    return;
  }
  const nameKey = name.toLocaleLowerCase("ko");
  if (championList.some((champion) => champion.name.toLocaleLowerCase("ko") === nameKey)) {
    showToast("같은 이름의 챔피언이 이미 등록되어 있습니다.", "error");
    return;
  }
  let id = "";
  do {
    id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  } while (championList.some((champion) => champion.id === id));
  const champion = { id, name, image: null, temporary: true };
  state.temporaryChampions.push({ id, name });
  championList.push(champion);
  persistState();
  renderChampions();
  closeTemporaryChampionModal();
  showToast(`${name}을(를) 임시 챔피언으로 등록했습니다.`);
}

function closeSettings() {
  $("settings-modal").hidden = true;
  $("settings-button").focus();
}

function updateSettingsAuthStatus() {
  const email = authenticatedUser?.email || "";
  $("auth-settings-status").textContent = email
    ? `Google 계정 로그인: ${email}${authenticatedUser.isAdmin ? " · 관리자" : ""}`
    : "허용된 Google 계정만 로그인할 수 있습니다.";
  $("account-button-label").textContent = email || "Google 로그인";
  $("settings-account-button").textContent = email ? "Google 로그아웃" : "Google 로그인";
  $("session-label").textContent = email || "로그인 필요";
  $("session-status").classList.toggle("connected", Boolean(email));
  $("admin-nav").hidden = !authenticatedUser?.isAdmin;
  $("temporary-champion-add-button").hidden = !authenticatedUser?.isAdmin;
  updateSharedRecordsStatus(sharedRecordsMode === "remote"
    ? `공용 Drafts 연결됨 · ${state.records.length.toLocaleString("ko-KR")}세트`
    : sharedRecordsMode === "local" ? "로컬 미리보기 · 공용 시트 API 없음" : "공용 Drafts 연결을 확인하는 중입니다.");
}

async function loadAuthSession() {
  if (!["http:", "https:"].includes(location.protocol)) return;
  authenticatedUser = readCachedAuthUser();
  updateSettingsAuthStatus();
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (response.status === 404) {
      authenticatedUser = null;
      clearCachedAuthUser();
      updateSettingsAuthStatus();
      return;
    }
    if (!response.ok) throw new Error(`로그인 상태 확인 실패 (HTTP ${response.status})`);
    const result = await response.json();
    const user = result.user || null;
    if (user && !["LCK", "LCK CL"].includes(user.defaultLeagueMode)) {
      throw new Error("사용자의 기본 리그 모드 정보가 올바르지 않습니다.");
    }
    authenticatedUser = user;
    if (user) saveCachedAuthUser(user);
    else clearCachedAuthUser();
  } catch (error) {
    console.error("Could not verify Google session.", error);
    showToast("Google 로그인 상태를 확인할 수 없습니다. 잠시 후 새로고침해 주세요.", "error", 5000);
  }
  updateSettingsAuthStatus();
}

function readCachedAuthUser() {
  try {
    const cached = JSON.parse(localStorage.getItem(AUTH_USER_STORAGE_KEY) || "null");
    if (!cached || typeof cached.email !== "string" || typeof cached.isAdmin !== "boolean") return null;
    return {
      email: cached.email,
      name: typeof cached.name === "string" ? cached.name : cached.email,
      avatar: typeof cached.avatar === "string" ? cached.avatar : "",
      isAdmin: cached.isAdmin,
      defaultLeagueMode: cached.defaultLeagueMode === "LCK CL" ? "LCK CL" : "LCK",
    };
  } catch (error) {
    console.error("Could not read the cached account profile.", error);
    return null;
  }
}

function saveCachedAuthUser(user) {
  try {
    localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify({
      email: user.email,
      name: user.name,
      avatar: user.avatar,
      isAdmin: user.isAdmin,
      defaultLeagueMode: user.defaultLeagueMode,
    }));
  } catch (error) {
    console.error("Could not save the cached account profile.", error);
  }
}

function clearCachedAuthUser() {
  try {
    localStorage.removeItem(AUTH_USER_STORAGE_KEY);
  } catch (error) {
    console.error("Could not clear the cached account profile.", error);
  }
}

async function startGoogleLogin() {
  if (authenticatedUser) {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
      if (!response.ok) throw new Error(`로그아웃 실패 (HTTP ${response.status})`);
      authenticatedUser = null;
      clearCachedAuthUser();
      updateSettingsAuthStatus();
      $("admin-user-list").replaceChildren();
      $("admin-users-status").textContent = "관리자 인증이 필요합니다.";
      setView("draft");
      showToast("Google 계정에서 로그아웃했습니다.");
    } catch (error) {
      console.error("Google logout failed.", error);
      showToast(error.message || "로그아웃하지 못했습니다.", "error");
    }
    return;
  }
  redirectToGoogleLogin();
}

function redirectToGoogleLogin() {
  if (!["http:", "https:"].includes(location.protocol)) {
    showToast("Google 로그인은 Cloudflare Pages에 배포된 사이트에서 사용할 수 있습니다.", "error", 5200);
    return;
  }
  location.assign("/api/auth/login");
}

function loadHistoryMatch(match) {
  const records = [...match.records].sort((a, b) => Number(a.gameNumber || 1) - Number(b.gameNumber || 1));
  const firstRecord = records[0];
  if (!firstRecord) return;
  const leagueMode = leagueModeForRecord(firstRecord);
  if (leagueMode && leagueMode !== state.leagueMode) setLeagueMode(leagueMode);

  state.gameNumber = Number(firstRecord.gameNumber) || 1;
  state.seriesId = firstRecord.seriesId || "";
  ensureSeriesId();
  state.date = firstRecord.date || "";
  state.ourTeam = firstRecord.ourTeam || DEFAULT_TEAM_BY_LEAGUE[state.leagueMode];
  state.opponentTeam = firstRecord.opponentTeam || "";
  state.matchOpponentTeams = {};
  state.gameDrafts = {};
  state.gameDraftHistory = {};
  state.gamePatches = {};
  state.gameMetadata = {};
  state.gameResults = {};
  state.seriesUsed = {};
  state.editingScrimIds = {};
  state.matchType = firstRecord.matchType || "스크림";
  state.league = firstRecord.league || scrimLeagueForTier(state.leagueMode);

  records.forEach((record) => {
    const gameNumber = Math.max(1, Number(record.gameNumber) || 1);
    const gameKey = String(gameNumber);
    const actions = Array.isArray(record.actions)
      ? Array.from({ length: 20 }, (_, index) => record.actions[index] ? { ...record.actions[index] } : null)
      : Array(20).fill(null);
    const blueTeam = record.blueTeam === "OPPONENT" || record.blueTeam === "상대 팀"
      || (record.blueTeam !== "OUR" && record.blueTeam !== "우리 팀" && record.blueTeamName === record.opponentTeam)
      ? "OPPONENT"
      : record.blueTeam === "미정" ? "미정" : "OUR";
    state.gameDrafts[gameKey] = actions;
    state.gameDraftHistory[gameKey] = actions.flatMap((entry, index) => entry ? [index] : []);
    state.gamePatches[gameKey] = typeof record.patchVersion === "string" ? record.patchVersion : "";
    linkedPatchGames(gameNumber).forEach((linkedGame) => {
      const linkedKey = String(linkedGame);
      if (!Object.prototype.hasOwnProperty.call(state.gamePatches, linkedKey)) {
        state.gamePatches[linkedKey] = state.gamePatches[gameKey];
      }
    });
    state.gameMetadata[gameKey] = normalizeGameMetadata({
      blueTeam,
      firstPick: record.firstPick,
      result: record.result,
    });
    state.gameResults[gameKey] = record.result || "미정";
    state.seriesUsed[gameKey] = Array.isArray(record.seriesUsed) ? [...record.seriesUsed] : [];
    state.editingScrimIds[gameKey] = record.id;
    state.matchOpponentTeams[String(matchStartGame(gameNumber))] = record.opponentTeam || "";
  });

  state.gameDrafts[String(state.gameNumber)] = state.gameDrafts[String(state.gameNumber)] || Array(20).fill(null);
  state.actions = state.gameDrafts[String(state.gameNumber)].map((entry) => entry ? { ...entry } : null);
  const savedActionHistory = state.gameDraftHistory[String(state.gameNumber)];
  state.actionHistory = Array.isArray(savedActionHistory) ? [...savedActionHistory] : [];
  const metadata = metadataForGame(state.gameNumber);
  state.blueTeam = metadata.blueTeam;
  state.firstPick = metadata.firstPick;
  state.result = metadata.result;
  state.patchVersion = state.gamePatches[String(state.gameNumber)] || "";
  state.notes = match.notes || "";

  $("match-date").value = state.date;
  $("patch-version").value = state.patchVersion;
  $("our-team").value = state.ourTeam;
  $("opponent-team").value = state.opponentTeam;
  $("blue-team").value = state.blueTeam;
  $("first-pick").value = state.firstPick;
  $("match-result").value = state.result;
  $("scrim-notes").value = state.notes;
  $("blue-team").querySelector('option[value="OUR"]').textContent = state.ourTeam;
  $("blue-team").querySelector('option[value="OPPONENT"]').textContent = state.opponentTeam || "상대 팀";
  updateRequiredFieldIndicators();
  updateTeamChoices();
  updateGameLabel();
  persistState();
  renderBoard();
  renderChampions();
  setView("draft");
  showToast(`${state.date || "날짜 없음"} ${state.opponentTeam || "상대 팀"} 스크림 기록을 불러왔습니다.`);
}

function renderHistory() {
  const rows = $("history-rows");
  const records = state.records.filter((record) => recordMatchesLeagueMode(record))
    .map((record) => normalizeLocalRecord(record))
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.gameNumber || 1) - (a.gameNumber || 1) || (b.savedAt || "").localeCompare(a.savedAt || ""));
  const matches = groupHistoryRecords(records);
  rows.replaceChildren();
  $("history-total").textContent = `${matches.length}매치 · ${records.length}세트`;
  $("history-undo").disabled = !state.historyUndo.length;
  $("history-empty").hidden = records.length > 0;
  $("history-table-wrap").hidden = records.length === 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cutoff = new Date(today);
  cutoff.setDate(cutoff.getDate() - 6);
  const cutoffDate = formatDateKey(cutoff);
  const todayDate = formatDateKey(today);
  const recentRecords = records.filter((record) => record.date >= cutoffDate && record.date <= todayDate);
  const recentMatches = matches.filter((match) => match.date >= cutoffDate && match.date <= todayDate);
  const allSetStats = getSetStats(records);
  const recentSetStats = getSetStats(recentRecords);
  const allMatchStats = getMatchStats(matches);
  const recentMatchStats = getMatchStats(recentMatches);
  $("history-summary").replaceChildren(
    historySummaryCard("스크림 전적 (전체)", allMatchStats, allSetStats),
    historySummaryCard("스크림 전적 (최근 7일)", recentMatchStats, recentSetStats),
  );
  renderOpponentMatchStats(matches);

  matches.forEach((match) => {
    const row = document.createElement("tr");
    const date = document.createElement("td");
    date.textContent = match.date || "—";
    const patch = document.createElement("td");
    patch.textContent = match.patchVersion || "—";
    const opponent = document.createElement("td");
    opponent.className = "match-cell";
    opponent.textContent = match.opponentTeam || "상대 팀";
    const result = document.createElement("td");
    result.appendChild(makeResultBadge(matchOutcome(match.records), formatMatchScore(match.records)));
    const setResults = document.createElement("td");
    setResults.className = "set-results";
    match.records.forEach((record) => {
      const set = document.createElement("span");
      set.className = "set-result";
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "history-delete-button";
      deleteButton.textContent = "×";
      deleteButton.title = `${record.gameNumber || 1}세트 기록 삭제`;
      deleteButton.setAttribute("aria-label", `${record.gameNumber || 1}세트 기록 삭제`);
      deleteButton.addEventListener("click", () => deleteHistoryRecord(record.id));
      set.append(`${record.gameNumber || 1}세트 `, makeResultBadge(record.result), deleteButton);
      setResults.appendChild(set);
    });
    const actions = document.createElement("td");
    actions.className = "history-actions-cell";
    const loadButton = document.createElement("button");
    loadButton.type = "button";
    loadButton.className = "sync-button";
    loadButton.textContent = "불러오기";
    loadButton.addEventListener("click", () => loadHistoryMatch(match));
    actions.appendChild(loadButton);
    const detailsRow = document.createElement("tr");
    detailsRow.hidden = true;
    const detailsCell = document.createElement("td");
    detailsCell.colSpan = 7;
    detailsCell.appendChild(makeSeriesDetails(match.records));
    detailsRow.appendChild(detailsCell);
    const detailsButton = document.createElement("button");
    detailsButton.className = "sync-button";
    detailsButton.textContent = "세트 기록";
    detailsButton.setAttribute("aria-expanded", "false");
    detailsButton.addEventListener("click", () => {
      detailsRow.hidden = !detailsRow.hidden;
      detailsButton.textContent = detailsRow.hidden ? "세트 기록" : "닫기";
      detailsButton.setAttribute("aria-expanded", String(!detailsRow.hidden));
    });
    actions.appendChild(detailsButton);
    const notes = document.createElement("td");
    notes.className = "history-notes";
    notes.textContent = match.notes || "—";
    row.append(date, patch, opponent, result, setResults, actions, notes);
    rows.append(row, detailsRow);
  });
}

function renderOpponentMatchStats(matches) {
  const rows = $("opponent-history-rows");
  const opponentStats = new Map();
  matches.forEach((match) => {
    const teamName = match.opponentTeam || "상대 팀";
    const key = normalizedTeamName(teamName) || teamName.toLocaleLowerCase("ko");
    if (!opponentStats.has(key)) {
      opponentStats.set(key, { teamName, wins: 0, losses: 0, draws: 0 });
    }
    const stats = opponentStats.get(key);
    const outcome = matchOutcome(match.records);
    if (outcome === "승") stats.wins += 1;
    if (outcome === "패") stats.losses += 1;
    if (outcome === "무") stats.draws += 1;
  });

  $("opponent-history-total").textContent = `${opponentStats.size}팀`;
  $("opponent-history-title").textContent = `${state.ourTeam || "우리 팀"} 상대팀별 매치 승률`;
  rows.replaceChildren();
  const sortedStats = [...opponentStats.values()].sort((a, b) => (
    (b.wins + b.losses + b.draws) - (a.wins + a.losses + a.draws)
    || a.teamName.localeCompare(b.teamName, "ko")
  ));
  if (!sortedStats.length) {
    const row = document.createElement("tr");
    const empty = document.createElement("td");
    empty.className = "opponent-history-empty";
    empty.colSpan = 5;
    empty.textContent = "매치 기록이 쌓이면 상대팀별 승률이 표시됩니다.";
    row.appendChild(empty);
    rows.appendChild(row);
    return;
  }

  sortedStats.forEach((stats) => {
    const row = document.createElement("tr");
    const team = document.createElement("th");
    team.scope = "row";
    team.textContent = stats.teamName;
    row.appendChild(team);
    [stats.wins, stats.losses, stats.draws].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      row.appendChild(cell);
    });

    const resolvedMatches = stats.wins + stats.losses;
    const rateCell = document.createElement("td");
    const rate = document.createElement("span");
    const winRate = calculateWinRate(stats.wins, stats.losses);
    rate.className = `opponent-win-rate ${
      !resolvedMatches ? "unresolved" : stats.wins > stats.losses ? "above" : stats.wins < stats.losses ? "below" : "even"
    }`;
    rate.textContent = resolvedMatches ? `${winRate}%` : "—";
    rateCell.appendChild(rate);
    row.appendChild(rateCell);
    rows.appendChild(row);
  });
}

function makeLckcArchiveRecords() {
  if (lckcArchiveRecords) return lckcArchiveRecords;
  const matches = Array.isArray(window.LCKC2026_DATA) ? window.LCKC2026_DATA : [];
  const playerRows = Array.isArray(window.LCKC2026_PLAYER_DATA) ? window.LCKC2026_PLAYER_DATA : [];
  const legacyRecords = matches.map((match) => {
    const league = match.league || "LCK CL";
    const leagueMode = league === "LCK" || league === "LCK CL" ? league : "";
    const firstTeam = match.blueFirst ? "BLUE" : "RED";
    const secondTeam = firstTeam === "BLUE" ? "RED" : "BLUE";
    const draft = {
      BLUE: { bans: match.blueBans, picks: match.bluePicks },
      RED: { bans: match.redBans, picks: match.redPicks },
    };
    const positionByPick = new Map();
    playerRows
      .filter((row) => row.league === league && row.id === match.id && Number(row.game || 1) === Number(match.game || 1))
      .forEach((row) => {
        const side = String(row.side || "").toUpperCase()
          || (normalizedTeamName(row.team) === normalizedTeamName(match.blue) ? "BLUE"
            : normalizedTeamName(row.team) === normalizedTeamName(match.red) ? "RED" : "");
        const lane = normalizeLane(row.position);
        if (side && lane && row.champion) {
          positionByPick.set(`${side}|${normalizeChampionId(row.champion)}`, lane);
        }
      });
    const used = { BLUE: { BAN: 0, PICK: 0 }, RED: { BAN: 0, PICK: 0 } };
    const actions = DRAFT_SEQUENCE.map(({ kind, team }) => {
      const side = team === "FIRST" ? firstTeam : secondTeam;
      const champion = draft[side][kind === "BAN" ? "bans" : "picks"][used[side][kind]];
      used[side][kind] += 1;
      const lane = kind === "PICK" ? positionByPick.get(`${side}|${normalizeChampionId(champion)}`) : null;
      return champion ? { id: champion, kind, team: side, lane: lane || null } : null;
    });
    const blueWon = match.blueWon === null ? null : Boolean(match.blueWon);
    const firstPick = match.blueFirst ? "선픽" : "후픽";
    return {
      id: `oe-2026:${match.id}`,
      source: "OE",
      league,
      tournamentName: match.tournamentName || league,
      stage: match.stage || match.stageName || match.round || "",
      date: match.date,
      matchDateTime: match.time,
      patchVersion: match.patch,
      gameNumber: match.game,
      matchType: "대회",
      ourTeam: displayTeamName(match.blue, leagueMode),
      opponentTeam: displayTeamName(match.red, leagueMode),
      blueTeam: "OUR",
      blueSide: "OUR",
      blueTeamName: displayTeamName(match.blue, leagueMode),
      redTeamName: displayTeamName(match.red, leagueMode),
      firstPick,
      redFirstPick: firstPick === "선픽" ? "후픽" : "선픽",
      result: blueWon === null ? "미정" : blueWon ? "승" : "패",
      leagueTier: leagueMode,
      actions,
      blueObjectives: match.blueObjectives || null,
      redObjectives: match.redObjectives || null,
    };
  });
  const gridRecords = makeGridArchiveRecords();
  const gridKeys = new Set(gridRecords.map(archiveRecordKey));
  lckcArchiveRecords = [
    ...legacyRecords.filter((record) => !gridKeys.has(archiveRecordKey(record))),
    ...gridRecords,
  ];
  return lckcArchiveRecords;
}

function archiveRecordKey(record) {
  const teams = [record.blueTeamName, record.redTeamName]
    .map(normalizedTeamName)
    .sort();
  return [record.date, analysisLeagueCategory(record.league, record.date), ...teams, record.gameNumber].join("|");
}

function gridLeagueForMatch(match) {
  const categories = Array.isArray(match.tournamentCategory) ? match.tournamentCategory : [];
  const international = matchAllowedInternationalTournament(match.tournamentName, match.date);
  if (international) return international.allowed ? international.league : "";
  if (categories.includes("LCK CL")) return "LCK CL";
  if (categories.includes("LCK")) return "LCK";
  if (categories.includes("LPL")) return "LPL";
  return analysisLeagueCategory(match.tournamentName, match.date);
}

function makeGridArchiveRecords() {
  return gridArchiveMatches.flatMap((match) => {
    if (!match || typeof match !== "object") return [];
    const blueTeamName = String(match.blueTeamName || "");
    const redTeamName = String(match.redTeamName || "");
    const winnerSide = String(match.winnerSide || "").toUpperCase();
    const sourceActions = Array.isArray(match.actions) ? match.actions : [];
    const actions = sourceActions
      .filter((action) => ["BAN", "PICK"].includes(String(action?.kind || "").toUpperCase())
        && ["BLUE", "RED"].includes(String(action?.side || action?.team || "").toUpperCase())
        && (action?.championName || action?.id))
      .sort((left, right) => Number(left.sequenceNumber || 0) - Number(right.sequenceNumber || 0))
      .map((action) => ({
        id: String(action.championName || action.id),
        kind: String(action.kind).toUpperCase(),
        team: String(action.side || action.team).toUpperCase(),
        lane: action.lane || null,
      }));
    if (!blueTeamName || !redTeamName || !["BLUE", "RED"].includes(winnerSide) || actions.length !== 20) return [];

    const league = gridLeagueForMatch(match);
    if (!league) return [];
    const leagueMode = league === "LCK" || league === "LCK CL" ? league : "";
    const blueWon = winnerSide === "BLUE";
    const firstPick = String(match.firstPickSide || "").toUpperCase() === "BLUE" ? "선픽" : "후픽";
    return [{
      id: `grid:${match.id}`,
      source: "GRID",
      league,
      tournamentName: match.tournamentName || "",
      stage: match.stage || match.stageName || match.round || "",
      date: match.date || "",
      patchVersion: match.patchVersion || "",
      gameNumber: match.gameNumber || 1,
      matchType: "대회",
      ourTeam: displayTeamName(blueTeamName, leagueMode),
      opponentTeam: displayTeamName(redTeamName, leagueMode),
      blueTeam: "OUR",
      blueSide: "OUR",
      blueTeamName: displayTeamName(blueTeamName, leagueMode),
      redTeamName: displayTeamName(redTeamName, leagueMode),
      firstPick,
      redFirstPick: firstPick === "선픽" ? "후픽" : "선픽",
      result: blueWon ? "승" : "패",
      leagueTier: leagueMode,
      actions,
      replayFile: match.replayFile
        && typeof match.replayFile.fileId === "string"
        && typeof match.replayFile.seriesId === "string"
        && Number(match.replayFile.gameNumber) === Number(match.gameNumber)
        && /\.rofl$/i.test(String(match.replayFile.fileName || ""))
        ? {
          fileId: match.replayFile.fileId,
          seriesId: match.replayFile.seriesId,
          gameNumber: Number(match.replayFile.gameNumber),
          fileName: match.replayFile.fileName,
        }
        : null,
    }];
  });
}

function makeGridScrimArchiveRecords() {
  return gridScrimArchiveMatches.flatMap((match) => {
    if (!match || typeof match !== "object"
      || !["LCK", "LCK CL"].includes(match.teamTier)
      || String(match.seriesType || "").toUpperCase() !== "SCRIM") return [];
    const blueTeamName = String(match.blueTeamName || "");
    const redTeamName = String(match.redTeamName || "");
    if (!blueTeamName || !redTeamName) return [];
    const actions = Array(20).fill(null);
    for (const action of Array.isArray(match.actions) ? match.actions : []) {
      const index = Number(action?.sequenceNumber) - 1;
      const kind = String(action?.kind || "").toUpperCase();
      const side = String(action?.side || action?.team || "").toUpperCase();
      if (!Number.isInteger(index) || index < 0 || index >= actions.length
        || !["BAN", "PICK"].includes(kind)
        || !["BLUE", "RED"].includes(side)
        || !(action.championName || action.id)) continue;
      actions[index] = {
        id: String(action.championName || action.id),
        kind,
        team: side,
        lane: action.lane || null,
      };
    }
    const league = match.teamTier;
    const firstPickSide = ["BLUE", "RED"].includes(String(match.firstPickSide || "").toUpperCase())
      ? String(match.firstPickSide).toUpperCase()
      : null;
    const winnerSide = ["BLUE", "RED"].includes(String(match.winnerSide || "").toUpperCase())
      ? String(match.winnerSide).toUpperCase()
      : null;
    const gameNumber = Number(match.gameNumber);
    const replayFile = match.replayFile
      && typeof match.replayFile.fileId === "string"
      && typeof match.replayFile.seriesId === "string"
      && Number(match.replayFile.gameNumber) === gameNumber
      && /\.rofl$/i.test(String(match.replayFile.fileName || ""))
      ? {
        fileId: match.replayFile.fileId,
        seriesId: match.replayFile.seriesId,
        gameNumber,
        fileName: match.replayFile.fileName,
      }
      : null;
    return [{
      id: `grid-scrim:${match.id}`,
      source: "GRID",
      seriesType: "SCRIM",
      teamTier: league,
      league,
      tournamentName: match.tournamentName || (league === "LCK" ? "KRX 스크림" : "KRX CL 스크림"),
      date: match.date || "",
      patchVersion: match.patchVersion || "",
      gameNumber: Number.isInteger(gameNumber) && gameNumber > 0 ? gameNumber : 1,
      matchType: "스크림",
      ourTeam: displayTeamName(blueTeamName, league),
      opponentTeam: displayTeamName(redTeamName, league),
      blueTeam: "OUR",
      blueSide: "OUR",
      blueTeamName: displayTeamName(blueTeamName, league),
      redTeamName: displayTeamName(redTeamName, league),
      firstPick: firstPickSide === "BLUE" ? "선픽" : firstPickSide === "RED" ? "후픽" : "미정",
      redFirstPick: firstPickSide === "BLUE" ? "후픽" : firstPickSide === "RED" ? "선픽" : "미정",
      result: winnerSide ? (winnerSide === "BLUE" ? "승" : "패") : "미정",
      leagueTier: league,
      actions,
      replayFile,
      replayStatus: String(match.replayStatus || (replayFile ? "READY" : "MISSING")),
    }];
  });
}

async function loadGridArchiveMatches() {
  if (location.protocol === "file:") return [];
  let timeoutId;
  try {
    const controller = new AbortController();
    timeoutId = window.setTimeout(() => controller.abort(), 5000);
    const matchesUrl = new URL("./data/processed/matches.json", location.href);
    matchesUrl.searchParams.set("_", String(Date.now()));
    const response = await fetch(matchesUrl, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const matches = Array.isArray(payload) ? payload : payload?.matches;
    if (!Array.isArray(matches)) throw new Error("matches.json must contain a matches array.");
    return matches;
  } catch (error) {
    console.warn("GRID match archive unavailable; using the existing app archive.", error);
    throw error;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

async function loadGridScrimArchiveMatches() {
  if (location.protocol === "file:") return [];
  const archiveUrl = new URL("/api/grid/scrims", location.origin);
  archiveUrl.searchParams.set("_", String(Date.now()));
  const response = await fetch(archiveUrl, {
    cache: "no-store",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Private SCRIM archive unavailable (HTTP ${response.status}).`);
  const payload = await response.json();
  if (!Array.isArray(payload?.matches)) throw new Error("Private SCRIM archive must contain a matches array.");
  return payload.matches;
}

async function loadPublishedGridSyncTimestamp() {
  if (location.protocol === "file:") return null;
  const statusUrl = new URL("./data/processed/grid-sync-status.json", location.href);
  statusUrl.searchParams.set("_", String(Date.now()));
  const response = await fetch(statusUrl, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GRID sync status unavailable (HTTP ${response.status}).`);
  const payload = await response.json();
  const timestamp = Date.parse(payload?.syncedAt || "");
  if (!Number.isFinite(timestamp)) throw new Error("GRID sync status contains an invalid timestamp.");
  gridPublishedSyncTimestamp = new Date(timestamp).toISOString();
  return gridPublishedSyncTimestamp;
}

function kstDateParts(timestamp = Date.now()) {
  const kst = new Date(timestamp + KST_OFFSET_MS);
  return {
    year: kst.getUTCFullYear(),
    month: kst.getUTCMonth() + 1,
    day: kst.getUTCDate(),
    hour: kst.getUTCHours(),
  };
}

function kstDateKey(timestamp = Date.now()) {
  const { year, month, day } = kstDateParts(timestamp);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function nextKstGridSyncTime(timestamp = Date.now()) {
  const { year, month, day, hour } = kstDateParts(timestamp);
  const todayAtTenKst = Date.UTC(year, month - 1, day, 13, 0, 0);
  return todayAtTenKst > timestamp || hour < 22
    ? todayAtTenKst
    : todayAtTenKst + 24 * 60 * 60 * 1000;
}

function formatGridSyncTimestamp(timestamp) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
  return `최근 업데이트: ${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}

function renderGridSyncTimestamp() {
  const label = $("draft-history-sync-time");
  let lastUpdated = "";
  try {
    lastUpdated = localStorage.getItem(GRID_SYNC_LAST_UPDATED_KEY) || "";
  } catch (error) {
    console.warn("Could not read GRID sync time from browser storage.", error);
  }
  const timestamp = Date.parse(lastUpdated);
  label.textContent = Number.isFinite(timestamp)
    ? formatGridSyncTimestamp(timestamp)
    : "최근 업데이트: 확인 전";
}

function rememberGridSyncTimestamp(timestamp = new Date().toISOString()) {
  try {
    localStorage.setItem(GRID_SYNC_LAST_UPDATED_KEY, timestamp);
  } catch (error) {
    console.warn("Could not save GRID sync time in browser storage.", error);
  }
  renderGridSyncTimestamp();
}

function setGridSyncStatus(message, stateName = "") {
  const status = $("draft-history-sync-status");
  status.textContent = message;
  status.dataset.state = stateName;
}

function waitForGridSync(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function readGridSyncResponse(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    cache: "no-store",
    credentials: "same-origin",
    headers: { Accept: "application/json", ...options.headers },
  });
  const body = await response.text();
  let payload = {};
  if (body) {
    try {
      payload = JSON.parse(body);
    } catch (error) {
      if (response.ok) throw new Error("The GRID sync service returned an invalid response.", { cause: error });
    }
  }
  return { response, payload };
}

function gridSyncUserMessage(status) {
  if (status === 401) return "로그인 후 리플레이 업데이트를 사용할 수 있습니다.";
  if (status === 403) return "리플레이 업데이트 요청이 거부되었습니다. 사이트에 다시 접속해 주세요.";
  if (status === 404 || status === 503) return "즉시 업데이트 기능이 서버에 설정되지 않았습니다. 관리자에게 문의해 주세요.";
  return "리플레이 데이터를 업데이트하지 못했습니다. API 권한 또는 네트워크 상태를 확인해 주세요.";
}

function changedGridMatchCount(previous, current) {
  const previousById = new Map(previous.map((match) => [String(match.id), JSON.stringify(match)]));
  return current.filter((match) => previousById.get(String(match.id)) !== JSON.stringify(match)).length;
}

async function refreshGridArchiveMatches() {
  const updatedMatches = await loadGridArchiveMatches();
  let updatedScrimMatches = gridScrimArchiveMatches;
  try {
    updatedScrimMatches = await loadGridScrimArchiveMatches();
  } catch (error) {
    console.warn("Could not refresh the authenticated KRX SCRIM archive; retaining the displayed data.", error);
    throw new Error("리플레이 데이터를 업데이트하지 못했습니다. API 권한 또는 네트워크 상태를 확인해 주세요.", { cause: error });
  }
  const changedCount = changedGridMatchCount(gridArchiveMatches, updatedMatches)
    + changedGridMatchCount(gridScrimArchiveMatches, updatedScrimMatches);
  gridArchiveMatches = updatedMatches;
  gridScrimArchiveMatches = updatedScrimMatches;
  renderDraftHistory();
  renderStats();
  try {
    rememberGridSyncTimestamp(await loadPublishedGridSyncTimestamp() || new Date().toISOString());
  } catch (error) {
    console.warn("Could not read published GRID sync time.", error);
    rememberGridSyncTimestamp();
  }
  return changedCount;
}

async function waitForPublishedGridSync(previousTimestamp, notBefore = 0, allowCurrent = false) {
  const previousTime = Date.parse(previousTimestamp || "") || 0;
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    try {
      const publishedTimestamp = await loadPublishedGridSyncTimestamp();
      const publishedTime = Date.parse(publishedTimestamp || "") || 0;
      if ((allowCurrent || publishedTime > previousTime) && publishedTime >= notBefore) return;
    } catch (error) {
      console.warn("Waiting for the published GRID sync status.", error);
    }
    await waitForGridSync(5000);
  }
  throw new Error("수집은 완료됐지만 최신 데이터 배포를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

async function pollGridSyncCompletion({ requestId = "", runId = "" }) {
  const deadline = Date.now() + 20 * 60 * 1000;
  while (Date.now() < deadline) {
    const query = requestId
      ? `requestId=${encodeURIComponent(requestId)}`
      : `runId=${encodeURIComponent(runId)}`;
    const { response, payload } = await readGridSyncResponse(`/api/grid/sync?${query}`);
    if (!response.ok) throw new Error(gridSyncUserMessage(response.status));
    if (payload.status === "completed") {
      if (payload.conclusion !== "success") throw new Error(gridSyncUserMessage(502));
      return;
    }
    await waitForGridSync(3000);
  }
  throw new Error("리플레이 업데이트가 예상보다 오래 걸립니다. 잠시 후 다시 확인해 주세요.");
}

async function updateGridArchiveNow() {
  if (gridSyncRequestPromise) return gridSyncRequestPromise;
  const button = $("draft-history-sync-button");
  button.disabled = true;
  button.textContent = "업데이트 중...";
  setGridSyncStatus("최신 GRID 데이터를 확인하고 있습니다.");
  gridSyncRequestPromise = (async () => {
    try {
      let previousSyncTimestamp = gridPublishedSyncTimestamp;
      try {
        previousSyncTimestamp = await loadPublishedGridSyncTimestamp() || previousSyncTimestamp;
      } catch (error) {
        console.warn("Could not read the previous GRID sync time.", error);
      }
      const { response, payload } = await readGridSyncResponse("/api/grid/sync", { method: "POST" });
      let runId = payload.runId ? String(payload.runId) : "";
      let requestId = payload.requestId || "";
      if (response.status !== 202 && response.status !== 409) {
        throw new Error(gridSyncUserMessage(response.status));
      }
      if (response.status === 409 && !runId) throw new Error(gridSyncUserMessage(502));
      setGridSyncStatus("GRID 수집 작업이 완료되기를 기다리고 있습니다.");
      await pollGridSyncCompletion({ requestId, runId });
      setGridSyncStatus("최신 데이터가 사이트에 반영되기를 기다리고 있습니다.");
      await waitForPublishedGridSync(
        previousSyncTimestamp,
        0,
        response.status === 409 && payload.status === "completed",
      );
      const changedCount = await refreshGridArchiveMatches();
      const message = changedCount > 0
        ? `리플레이 업데이트 완료 (신규 ${changedCount}건 반영)`
        : "이미 최신 상태입니다.";
      setGridSyncStatus(message, "success");
      showToast(message, "success", 4500);
    } catch (error) {
      console.error("GRID replay update failed.", error);
      const message = error.message?.startsWith("로그인 ")
        || error.message?.startsWith("리플레이 업데이트 요청")
        || error.message?.startsWith("즉시 업데이트 기능")
        || error.message?.startsWith("리플레이 데이터를")
        || error.message?.startsWith("리플레이 업데이트가")
        || error.message?.startsWith("수집은 완료됐지만")
        ? error.message
        : gridSyncUserMessage(502);
      setGridSyncStatus(message, "error");
      showToast(message, "error", 5500);
    } finally {
      button.disabled = false;
      button.textContent = "실시간 업데이트";
      gridSyncRequestPromise = null;
    }
  })();
  return gridSyncRequestPromise;
}

function rememberScheduledGridSyncDay(day) {
  try {
    localStorage.setItem(GRID_SYNC_LAST_SCHEDULED_DAY_KEY, day);
  } catch (error) {
    console.warn("Could not save scheduled GRID sync date in browser storage.", error);
  }
}

async function runScheduledGridSync(day, scheduledAt) {
  if (gridScheduledSyncPromise) return gridScheduledSyncPromise;
  gridScheduledSyncPromise = (async () => {
    const deadline = Date.now() + 2 * 60 * 60 * 1000;
    try {
      setGridSyncStatus("오늘의 GRID 업데이트 완료를 기다리고 있습니다.");
      while (Date.now() < deadline) {
        const { response, payload } = await readGridSyncResponse("/api/grid/sync?latest=1");
        if ([404, 401, 403, 503].includes(response.status)) {
          await waitForPublishedGridSync("", scheduledAt);
          const changedCount = await refreshGridArchiveMatches();
          setGridSyncStatus(changedCount
            ? `리플레이 업데이트 완료 (신규 ${changedCount}건 반영)`
            : "밴픽 기록을 최신 데이터로 확인했습니다.", "success");
          rememberScheduledGridSyncDay(day);
          return;
        }
        if (!response.ok) throw new Error(gridSyncUserMessage(response.status));

        const runCreatedAt = Date.parse(payload.createdAt || "");
        const runBelongsToToday = payload.event === "schedule"
          && Number.isFinite(runCreatedAt)
          && runCreatedAt >= scheduledAt - 60 * 60 * 1000;
        if (runBelongsToToday && payload.status === "completed") {
          if (payload.conclusion !== "success") throw new Error(gridSyncUserMessage(502));
          await waitForPublishedGridSync("", scheduledAt);
          const changedCount = await refreshGridArchiveMatches();
          setGridSyncStatus(changedCount
            ? `리플레이 업데이트 완료 (신규 ${changedCount}건 반영)`
            : "밴픽 기록을 최신 데이터로 확인했습니다.", "success");
          rememberScheduledGridSyncDay(day);
          return;
        }
        await waitForGridSync(30_000);
      }
      throw new Error("정기 GRID 업데이트 상태를 확인하지 못했습니다.");
    } catch (error) {
      console.error("Scheduled GRID archive refresh failed.", error);
      setGridSyncStatus("정기 리플레이 업데이트 상태를 확인하지 못했습니다. 다시 접속하면 재확인합니다.", "error");
    } finally {
      gridScheduledSyncPromise = null;
    }
  })();
  return gridScheduledSyncPromise;
}

function maybeRunScheduledGridSync() {
  const now = Date.now();
  let lastScheduledDay = "";
  let scheduledAt = 0;
  try {
    lastScheduledDay = localStorage.getItem(GRID_SYNC_LAST_SCHEDULED_DAY_KEY) || "";
    scheduledAt = Number(localStorage.getItem(GRID_SYNC_SCHEDULE_TARGET_KEY)) || 0;
  } catch (error) {
    console.warn("Could not read GRID sync schedule from browser storage.", error);
  }
  if (!scheduledAt || scheduledAt > now) {
    const { year, month, day, hour } = kstDateParts(now);
    if (hour < 22) return;
    scheduledAt = Date.UTC(year, month - 1, day, 13);
  }
  const day = kstDateKey(scheduledAt);
  if (lastScheduledDay === day || gridScheduledSyncPromise) return;
  void runScheduledGridSync(day, scheduledAt);
}

function scheduleGridArchiveSync() {
  if (gridSyncTimerId !== null) window.clearTimeout(gridSyncTimerId);
  const scheduledAt = nextKstGridSyncTime();
  try {
    localStorage.setItem(GRID_SYNC_SCHEDULE_TARGET_KEY, String(scheduledAt));
  } catch (error) {
    console.warn("Could not save GRID sync schedule in browser storage.", error);
  }
  gridSyncTimerId = window.setTimeout(() => {
    if (Date.now() + 100 < scheduledAt) {
      scheduleGridArchiveSync();
      return;
    }
    scheduleGridArchiveSync();
    void runScheduledGridSync(kstDateKey(scheduledAt), scheduledAt);
  }, Math.max(100, scheduledAt - Date.now() + 100));
}

function renderDraftHistoryFilters() {
  const container = $("draft-history-filters");
  const discoveredTeams = [...new Set([...makeLckcArchiveRecords(), ...makeGridScrimArchiveRecords(), ...state.records]
    .filter((record) => recordMatchesLeagueMode(record))
    .flatMap((record) => [record.blueTeamName, record.redTeamName]))]
    .filter(Boolean);
  const directoryTeams = (LEAGUE_TEAM_DIRECTORY[state.leagueMode] || []).map((team) => team.code);
  const otherTeams = discoveredTeams
    .filter((team) => !directoryTeams.includes(team))
    .sort((a, b) => a.localeCompare(b, "ko"));
  const filters = [
    { value: "ALL", label: "모두 보기" },
    { value: "SCRIM", label: "스크림만 보기" },
    ...directoryTeams.map((team) => ({ value: `TEAM:${team}`, label: team })),
    { value: "OTHER", label: "기타" },
    ...otherTeams.map((team) => ({ value: `TEAM:${team}`, label: team })),
  ];
  container.replaceChildren();
  filters.forEach(({ value, label }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `draft-history-filter${draftHistoryFilter === value ? " active" : ""}`;
    button.dataset.draftHistoryFilter = value;
    button.setAttribute("aria-pressed", String(draftHistoryFilter === value));
    button.textContent = label;
    container.appendChild(button);
  });
}

function renderDraftHistorySourceFilters() {
  const container = $("draft-history-source-filters");
  const filters = [
    { value: "ALL", label: "전체" },
    { value: "OFFICIAL", label: "공식" },
    { value: "KRX_SCRIM", label: "KRX 스크림" },
    { value: "KRX_CL_SCRIM", label: "KRX CL 스크림" },
  ];
  container.replaceChildren();
  filters.forEach(({ value, label }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `draft-history-filter${draftHistorySourceFilter === value ? " active" : ""}`;
    button.dataset.draftHistorySourceFilter = value;
    button.setAttribute("aria-pressed", String(draftHistorySourceFilter === value));
    button.textContent = label;
    container.appendChild(button);
  });
}

function sortDraftHistoryByMatchup(records) {
  const groups = new Map();
  records.forEach((record) => {
    const teams = [
      record.blueTeamName || record.ourTeam || "",
      record.redTeamName || record.opponentTeam || "",
    ].map((team) => String(team).trim().toLocaleLowerCase("ko")).sort();
    const key = JSON.stringify([record.date || "", ...teams]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  });

  return [...groups.values()].flatMap((group) => {
    const gameNumbers = group.map((record) => {
      const match = String(record.gameNumber ?? "").match(/\d+/);
      return match ? Number(match[0]) : null;
    });
    if (!gameNumbers.every((gameNumber) => Number.isSafeInteger(gameNumber))) return group;
    return group
      .map((record, index) => ({ record, gameNumber: gameNumbers[index], index }))
      .sort((a, b) => a.gameNumber - b.gameNumber || a.index - b.index)
      .map(({ record }) => record);
  });
}

function renderDraftHistory() {
  const container = $("draft-history-groups");
  renderDraftHistorySourceFilters();
  renderDraftHistoryFilters();
  const selectedTeam = draftHistoryFilter.startsWith("TEAM:") ? draftHistoryFilter.slice(5) : "";
  const otherTeamFilter = draftHistoryFilter === "OTHER";
  const directoryTeams = (LEAGUE_TEAM_DIRECTORY[state.leagueMode] || []).map((team) => team.code);
  const directoryTeamKeys = new Set(directoryTeams.map(rawTeamNameKey));
  const isDirectoryTeam = (teamName) => directoryTeamKeys.has(rawTeamNameKey(teamCodeForName(teamName, state.leagueMode)));
  const isFlatView = draftHistoryGameOneOnly || draftHistoryPickFilter !== "ALL";
  $("draft-history-game-one-filter").classList.toggle("active", draftHistoryGameOneOnly);
  $("draft-history-game-one-filter").setAttribute("aria-pressed", String(draftHistoryGameOneOnly));
  $("draft-history-first-pick-filter").classList.toggle("active", draftHistoryPickFilter === "FIRST");
  $("draft-history-first-pick-filter").setAttribute("aria-pressed", String(draftHistoryPickFilter === "FIRST"));
  $("draft-history-second-pick-filter").classList.toggle("active", draftHistoryPickFilter === "SECOND");
  $("draft-history-second-pick-filter").setAttribute("aria-pressed", String(draftHistoryPickFilter === "SECOND"));
  const allRecords = [...state.records, ...makeLckcArchiveRecords(), ...makeGridScrimArchiveRecords()]
    .filter((record) => recordMatchesLeagueMode(record));
  const records = allRecords
    .filter((record) => {
      const isScrim = String(record.seriesType || "").toUpperCase() === "SCRIM";
      if (draftHistorySourceFilter === "OFFICIAL" && isScrim) return false;
      if (draftHistorySourceFilter === "KRX_SCRIM" && (!isScrim || record.teamTier !== "LCK")) return false;
      if (draftHistorySourceFilter === "KRX_CL_SCRIM" && (!isScrim || record.teamTier !== "LCK CL")) return false;
      const recordTeams = [
        record.blueTeamName || record.ourTeam,
        record.redTeamName || record.opponentTeam,
      ].filter(Boolean);
      const otherTeams = recordTeams.filter((team) => !isDirectoryTeam(team));
      if (draftHistoryFilter === "SCRIM" && (record.source === "OE" || (record.matchType || "스크림") !== "스크림")) return false;
      if (otherTeamFilter && !otherTeams.length) return false;
      if (selectedTeam && !recordTeams.includes(selectedTeam)) return false;
      if (draftHistoryGameOneOnly && Number(record.gameNumber || 1) !== 1) return false;
      const focusTeam = selectedTeam || (otherTeamFilter ? otherTeams[0] : "");
      if (draftHistoryPickFilter !== "ALL"
        && (pickRoleForTeam(record, focusTeam) === "선픽") !== (draftHistoryPickFilter === "FIRST")) return false;
      return true;
    })
    .sort((a, b) => (b.date || "").localeCompare(a.date || "")
      || (isFlatView
        ? (b.matchDateTime || b.savedAt || "").localeCompare(a.matchDateTime || a.savedAt || "")
          || Number(b.gameNumber || 1) - Number(a.gameNumber || 1)
        : (a.matchDateTime || a.savedAt || "").localeCompare(b.matchDateTime || b.savedAt || "")
          || Number(a.gameNumber || 1) - Number(b.gameNumber || 1)));
  const sortedRecords = sortDraftHistoryByMatchup(records);
  const visibleRecords = sortedRecords.slice(0, draftHistoryVisibleCount);
  const grouped = new Map();
  if (!isFlatView) {
    visibleRecords.forEach((record) => {
      const date = record.date || "날짜 없음";
      if (!grouped.has(date)) grouped.set(date, []);
      grouped.get(date).push(record);
    });
  }
  container.replaceChildren();
  $("draft-history-total").textContent = `${sortedRecords.length}세트`;
  $("draft-history-empty").hidden = sortedRecords.length > 0;
  $("draft-history-empty").querySelector("strong").textContent = selectedTeam && !sortedRecords.length
    ? `선택한 팀의 ${state.leagueMode} 밴픽 기록이 없습니다.`
    : otherTeamFilter && !sortedRecords.length
      ? "기타 팀의 밴픽 기록이 없습니다."
      : draftHistoryFilter === "SCRIM" && !sortedRecords.length
        ? "저장된 스크림 밴픽 기록이 없습니다."
        : "아직 저장된 밴픽 기록이 없습니다.";
  $("draft-history-load-more-wrap").hidden = visibleRecords.length >= sortedRecords.length;
  $("draft-history-load-more").textContent = `더 보기 (${visibleRecords.length} / ${sortedRecords.length})`;
  if (isFlatView) {
    const cards = document.createElement("div");
    cards.className = "draft-history-cards draft-history-flat";
    visibleRecords.forEach((record) => cards.appendChild(makeDraftArchiveCard(record, true)));
    container.appendChild(cards);
  }
  for (const [date, dateRecords] of grouped) {
    const group = document.createElement("section");
    group.className = "draft-history-day";
    const dateLabel = document.createElement("div");
    dateLabel.className = "draft-history-date";
    const dateText = document.createElement("span");
    dateText.textContent = date.replace(/-/g, "\n");
    const patches = [...new Set(dateRecords.map((record) => record.patchVersion).filter(Boolean))];
    const patchText = document.createElement("small");
    patchText.className = "draft-history-patch";
    patchText.textContent = patches.join(" · ") || "패치 미상";
    dateLabel.append(dateText, patchText);
    const cards = document.createElement("div");
    cards.className = "draft-history-cards";
    dateRecords.forEach((record) => cards.appendChild(makeDraftArchiveCard(record)));
    group.append(dateLabel, cards);
    container.appendChild(group);
  }
}

function makeDraftArchiveCard(record, showDatePatch = false) {
  const card = document.createElement("article");
  card.className = "draft-archive-card";
  const blueName = record.blueTeamName || (teamSide(record, record.ourTeam) === "BLUE" ? record.ourTeam : record.opponentTeam) || "블루팀";
  const redName = record.redTeamName || (teamSide(record, record.ourTeam) === "RED" ? record.ourTeam : record.opponentTeam) || "레드팀";
  const blueResult = record.result === "미정" ? "미정" : outcomeForTeam(record, blueName);
  const redResult = record.result === "미정" ? "미정" : outcomeForTeam(record, redName);
  const firstPickSide = bluePickRole(record) === "선픽" ? "BLUE" : "RED";
  const secondPickSide = firstPickSide === "BLUE" ? "RED" : "BLUE";
  const teams = {
    BLUE: { name: blueName, result: blueResult },
    RED: { name: redName, result: redResult },
  };
  const header = document.createElement("header");
  header.className = "draft-archive-header";
  const firstPickTeam = makeDraftArchiveTeam(teams[firstPickSide].name, firstPickSide, teams[firstPickSide].result, "선픽");
  const center = document.createElement("div");
  center.className = "draft-archive-center";
  const game = document.createElement("strong");
  game.textContent = `GAME ${record.gameNumber || 1}`;
  const versus = document.createElement("span");
  versus.textContent = "VS";
  center.append(game, versus);
  const secondPickTeam = makeDraftArchiveTeam(teams[secondPickSide].name, secondPickSide, teams[secondPickSide].result, "후픽");
  header.append(firstPickTeam, center, secondPickTeam);
  let replayButton = null;
  if (record.source === "GRID") {
    replayButton = document.createElement("a");
    replayButton.className = `draft-archive-replay-download${record.replayFile ? "" : " disabled"}`;
    replayButton.textContent = record.replayFile ? "리플레이 다운로드"
      : record.replayStatus === "NO_LICENSE" ? "권한 없음"
        : record.replayStatus === "PENDING" ? "리플레이 업로드 대기" : "리플레이 없음";
    replayButton.setAttribute("aria-disabled", String(!record.replayFile));
    if (record.replayFile) {
      const query = new URLSearchParams({
        seriesId: record.replayFile.seriesId,
        fileId: record.replayFile.fileId,
      });
      replayButton.href = `/api/download-replay?${query.toString()}`;
      replayButton.download = record.replayFile.fileName;
    } else {
      replayButton.tabIndex = -1;
    }
  }
  if (showDatePatch) {
    const datePatch = document.createElement("div");
    datePatch.className = "draft-archive-date-patch";
    const date = document.createElement("span");
    date.textContent = record.date || "날짜 없음";
    const patch = document.createElement("small");
    patch.textContent = record.patchVersion || "패치 미상";
    datePatch.append(date, patch);
    header.appendChild(datePatch);
  }
  const table = document.createElement("table");
  table.className = "draft-archive-table";
  const body = document.createElement("tbody");
  const order = draftOrderForRecord(record);
  const phases = [
    { kind: "BAN", start: 0, end: 6 },
    { kind: "PICK", start: 6, end: 12 },
    { kind: "BAN", start: 12, end: 16 },
    { kind: "PICK", start: 16, end: 20 },
  ];
  phases.forEach(({ kind, start, end }, phaseIndex) => {
    const bySide = { BLUE: [], RED: [] };
    for (let index = start; index < end; index += 1) {
      const action = order[index];
      bySide[action.team].push({ entry: record.actions?.[index] });
    }
    const rowCount = Math.max(bySide.BLUE.length, bySide.RED.length);
    for (let index = 0; index < rowCount; index += 1) {
      const row = document.createElement("tr");
      row.className = `${kind === "BAN" ? "draft-archive-ban" : "draft-archive-pick"}${phaseIndex && index === 0 ? " draft-archive-phase-start" : ""}`;
      const firstSeparator = kind === "PICK" && (
        (phaseIndex === 1 && index === 0)
      );
      const secondSeparator = kind === "PICK" && (
        (phaseIndex === 1 && index === 1)
        || (phaseIndex === 3 && index === 0)
      );
      const firstCell = makeDraftArchiveChampionCell(bySide[firstPickSide][index], kind, index, firstPickSide, "first-pick");
      const secondCell = makeDraftArchiveChampionCell(bySide[secondPickSide][index], kind, index, secondPickSide, "second-pick");
      firstCell.classList.toggle("draft-archive-separator-after", firstSeparator);
      secondCell.classList.toggle("draft-archive-separator-after", secondSeparator);
      row.append(
        firstCell,
        makeDraftArchiveTypeCell(kind),
        secondCell,
      );
      body.appendChild(row);
    }
  });
  table.appendChild(body);
  card.append(header, table);
  if (replayButton) {
    const footer = document.createElement("footer");
    footer.className = "draft-archive-footer";
    footer.appendChild(replayButton);
    card.appendChild(footer);
  }
  return card;
}

function makeDraftArchiveTeam(name, side, result, pickRole) {
  const team = document.createElement("div");
  team.className = `draft-archive-team ${side.toLowerCase()} ${pickRole === "선픽" ? "first-pick" : "second-pick"}`;
  const sideLabel = document.createElement("span");
  sideLabel.textContent = `${side}-${pickRole}`;
  const teamNameNode = document.createElement("strong");
  teamNameNode.textContent = name || `${side}팀`;
  teamNameNode.title = teamNameNode.textContent;
  team.append(sideLabel, teamNameNode, makeResultBadge(result));
  return team;
}

function makeDraftArchiveTypeCell(kind) {
  const cell = document.createElement("td");
  cell.className = `draft-archive-type ${kind.toLowerCase()}`;
  cell.textContent = kind === "BAN" ? "밴" : "픽";
  return cell;
}

function makeDraftArchiveChampionCell(slot, kind, pickIndex, side, pickRole) {
  const cell = document.createElement("td");
  cell.className = `draft-archive-champion ${side.toLowerCase()} ${pickRole}`;
  if (!slot?.entry) {
    cell.textContent = "—";
    return cell;
  }
  const { entry } = slot;
  if (entry.noBan) {
    cell.textContent = "노밴";
    return cell;
  }
  const champion = championById(entry.id);
  if (!champion) {
    cell.textContent = entry.id || "—";
    return cell;
  }
  const imageUrl = championImageUrl(champion);
  const image = imageUrl ? document.createElement("img") : null;
  if (image) {
    image.className = "draft-archive-champion-image";
    image.src = imageUrl;
    image.alt = "";
    image.loading = "lazy";
  }
  const name = document.createElement("span");
  name.className = "draft-archive-champion-name";
  name.textContent = champion.name;
  name.title = champion.name;
  const content = document.createElement("span");
  content.className = `draft-archive-champion-content ${pickRole}`;
  const positionSlot = document.createElement("span");
  positionSlot.className = "draft-archive-position-slot";
  let positionIcon = null;
  if (kind === "PICK" && entry.lane) {
    positionIcon = document.createElement("img");
    positionIcon.className = "draft-history-position-icon";
    positionIcon.src = POSITION_MARK_URLS[entry.lane];
    positionIcon.alt = LANES.find((lane) => lane.id === entry.lane)?.label || "";
    positionSlot.appendChild(positionIcon);
  }
  if (pickRole === "first-pick") {
    content.append(name, image, positionSlot);
  } else {
    content.append(positionSlot, ...(image ? [image] : []), name);
  }
  cell.appendChild(content);
  return cell;
}

async function deleteHistoryRecord(recordId) {
  const index = state.records.findIndex((record) => record.id === recordId);
  if (index < 0) {
    showToast("삭제할 세트 기록을 찾지 못했습니다.", "error");
    return;
  }
  const record = state.records[index];
  try {
    await deleteRecordFromSharedDb(recordId);
  } catch (error) {
    console.error("Could not delete the shared scrim record.", error);
    showToast(`공용 시트에서 기록을 삭제하지 못했습니다: ${error.message}`, "error", 6500);
    return;
  }
  const currentIndex = state.records.findIndex((saved) => saved.id === recordId);
  if (currentIndex >= 0) state.records.splice(currentIndex, 1);
  const previousUndo = [...state.historyUndo];
  state.historyUndo = [...previousUndo, { record, index: currentIndex < 0 ? index : currentIndex }].slice(-50);
  if (!persistState() && sharedRecordsMode !== "remote") {
    state.records.splice(Math.min(index, state.records.length), 0, record);
    state.historyUndo = previousUndo;
    return;
  }
  renderRecordViews();
  showToast(`GAME ${record.gameNumber || 1} 기록을 공용 시트에서 삭제했습니다. 되돌리기 버튼으로 복원할 수 있습니다.`);
}

async function undoHistoryDelete() {
  const deleted = state.historyUndo[state.historyUndo.length - 1];
  if (!deleted) return;
  const { record, index } = deleted;
  if (state.records.some((saved) => saved.id === record.id)) {
    showToast("이 기록은 이미 복원되어 있습니다.", "error");
    return;
  }
  const previousRecords = [...state.records];
  state.historyUndo = state.historyUndo.slice(0, -1);
  state.records.splice(Math.min(index, state.records.length), 0, record);
  if (sharedRecordsMode === "remote") {
    try {
      await saveRecordToSharedDb(record.id);
    } catch (error) {
      state.records = previousRecords;
      state.historyUndo = [...state.historyUndo, deleted].slice(-50);
      showToast(`공용 시트에서 기록을 복원하지 못했습니다: ${error.message}`, "error", 6500);
      return;
    }
  }
  if (!persistState() && sharedRecordsMode !== "remote") {
    state.records = previousRecords;
    state.historyUndo = [...state.historyUndo, deleted].slice(-50);
    return;
  }
  renderRecordViews();
  showToast(`GAME ${record.gameNumber || 1} 기록을 공용 시트에 복원했습니다.`);
}

function formatDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function groupHistoryRecords(records) {
  const groups = new Map();
  records.forEach((record) => {
    const matchType = record.matchType || "스크림";
    const gameNumber = Math.max(1, Number(record.gameNumber) || 1);
    const matchNumber = matchType === "스크림" ? Math.floor((gameNumber - 1) / 3) + 1 : 1;
    const seriesKey = record.seriesId
      ? `series:${record.seriesId}`
      : `legacy:${JSON.stringify([record.date || "", matchType, record.ourTeam || "", record.opponentTeam || ""])}`;
    const key = `${seriesKey}:match:${matchNumber}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  });
  return [...groups.values()].map((group) => {
    const sortedRecords = group.sort((a, b) => Number(a.gameNumber || 1) - Number(b.gameNumber || 1) || (a.savedAt || "").localeCompare(b.savedAt || ""));
    const latestRecord = sortedRecords.reduce((latest, record) => (record.savedAt || "") > (latest.savedAt || "") ? record : latest, sortedRecords[0]);
    return {
      records: sortedRecords,
      date: latestRecord.date || "",
      patchVersion: latestRecord.patchVersion || "",
      opponentTeam: latestRecord.opponentTeam || "상대 팀",
      notes: latestRecord.notes || "",
      savedAt: latestRecord.savedAt || "",
    };
  }).sort((a, b) => b.date.localeCompare(a.date) || b.savedAt.localeCompare(a.savedAt));
}

function getSetStats(records) {
  const wins = records.filter((record) => record.result === "승").length;
  const losses = records.filter((record) => record.result === "패").length;
  const draws = records.filter((record) => record.result === "무").length;
  return { wins, losses, draws };
}

function matchOutcome(records) {
  const { wins, losses, draws } = getSetStats(records);
  if (!wins && !losses && !draws) return "미정";
  if (wins > losses) return "승";
  if (losses > wins) return "패";
  return "무";
}

function formatMatchScore(records) {
  const { wins, losses, draws } = getSetStats(records);
  if (!wins && !losses && !draws) return "미정";
  return `${wins}승 ${losses}패${draws ? ` ${draws}무` : ""}`;
}

function getMatchStats(matches) {
  const outcomes = matches.map((match) => matchOutcome(match.records));
  return {
    wins: outcomes.filter((outcome) => outcome === "승").length,
    losses: outcomes.filter((outcome) => outcome === "패").length,
    draws: outcomes.filter((outcome) => outcome === "무").length,
  };
}

function historySummaryCard(title, matchStats, setStats) {
  const card = document.createElement("section");
  card.className = "history-summary-card";
  const heading = document.createElement("h2");
  heading.className = "history-summary-title";
  heading.textContent = title;
  const stats = document.createElement("div");
  stats.className = "history-summary-stats";
  stats.append(
    historySummaryStat("매치 기준", matchStats),
    historySummaryStat("세트 기준", setStats),
  );
  card.append(heading, stats);
  return card;
}

function historySummaryStat(label, stats) {
  const item = document.createElement("div");
  item.className = "history-summary-stat";
  const heading = document.createElement("span");
  heading.className = "history-summary-stat-label";
  heading.textContent = label;
  const record = document.createElement("strong");
  record.className = "history-summary-record";
  record.textContent = `${stats.wins}승 ${stats.losses}패 ${stats.draws}무`;
  const rate = document.createElement("div");
  const trend = stats.wins > stats.losses ? "above" : stats.wins < stats.losses ? "below" : "even";
  rate.className = `history-summary-rate ${trend}`;
  const rateLabel = document.createElement("span");
  rateLabel.textContent = "승률";
  const rateValue = document.createElement("strong");
  rateValue.textContent = `${calculateWinRate(stats.wins, stats.losses)}%`;
  rate.append(rateLabel, rateValue);
  item.append(heading, record, rate);
  return item;
}

function makeResultBadge(result, label) {
  const badge = document.createElement("span");
  const classes = { 승: "win", 패: "loss", 무: "draw" };
  const labels = { 승: "승", 패: "패", 무: "무" };
  badge.className = `result-badge ${classes[result] || "pending"}`;
  badge.textContent = label || labels[result] || "미정";
  return badge;
}

function makeSeriesDetails(records) {
  const details = document.createElement("div");
  details.className = "series-records";
  records.forEach((record) => {
    const item = document.createElement("section");
    item.className = "series-record";
    const header = document.createElement("div");
    header.className = "series-record-header";
    const title = document.createElement("strong");
    title.textContent = `GAME ${record.gameNumber || 1}`;
    header.append(title, makeResultBadge(record.result));
    const draftSummary = document.createElement("p");
    draftSummary.textContent = `픽: ${formatActionList(record, "PICK")} · 밴: ${formatActionList(record, "BAN")}`;
    const controls = document.createElement("div");
    controls.className = "series-record-controls";
    const detail = makeRecordDetails(record);
    detail.hidden = true;
    const detailButton = document.createElement("button");
    detailButton.className = "sync-button";
    detailButton.textContent = "밴픽 보기";
    detailButton.setAttribute("aria-expanded", "false");
    detailButton.addEventListener("click", () => {
      detail.hidden = !detail.hidden;
      detailButton.textContent = detail.hidden ? "밴픽 보기" : "밴픽 닫기";
      detailButton.setAttribute("aria-expanded", String(!detail.hidden));
    });
    controls.appendChild(detailButton);
    if (record.sheetsSynced) {
      const synced = document.createElement("span");
      synced.className = "sync-state synced";
      synced.textContent = "✓ Sheets 저장됨";
      controls.appendChild(synced);
    } else {
      const syncButton = document.createElement("button");
      syncButton.className = "sync-button";
      syncButton.textContent = "Sheets에 저장";
      syncButton.addEventListener("click", () => {
        if (!authenticatedUser) {
          showToast("Google 계정으로 로그인해 주세요.", "error");
          return;
        }
        connectGoogleAndSync(record.id);
      });
      controls.appendChild(syncButton);
    }
    item.append(header, draftSummary, controls, detail);
    details.appendChild(item);
  });
  return details;
}

function makeRecordDetails(record) {
  const details = document.createElement("div");
  details.className = "record-details";
  const order = draftOrderForRecord(record);
  order.forEach((action, index) => {
    const entry = record.actions?.[index];
    if (!entry) return;
    const item = document.createElement("span");
    const champion = entry.noBan ? "노밴" : championById(entry.id)?.name || entry.id;
    item.textContent = `${index + 1}. ${action.team === "BLUE" ? record.blueTeamName || "블루팀" : record.redTeamName || "레드팀"} ${action.kind === "BAN" ? "밴" : "픽"} · ${champion}`;
    details.appendChild(item);
  });
  if (!details.childElementCount) details.textContent = "저장된 밴픽이 없습니다.";
  return details;
}

function draftOrderForRecord(record) {
  const blueFirst = bluePickRole(record) === "선픽";
  const first = blueFirst ? "BLUE" : "RED";
  const second = first === "BLUE" ? "RED" : "BLUE";
  return DRAFT_SEQUENCE.map(({ kind, team }) => ({ kind, team: team === "FIRST" ? first : second }));
}

function statCard(label, value) {
  const card = document.createElement("div");
  card.className = "stat-card";
  const title = document.createElement("div");
  title.className = "stat-card-label";
  title.textContent = label;
  const number = document.createElement("div");
  number.className = "stat-card-value";
  if (typeof value === "number") number.textContent = String(value);
  else number.innerHTML = value;
  card.append(title, number);
  return card.outerHTML;
}

function calculateWinRate(wins, losses) {
  const resolved = wins + losses;
  return resolved ? Math.round(wins / resolved * 100) : 0;
}

function createPatchOption(value, labelText, checked, onChange) {
  const label = document.createElement("label");
  label.className = "champion-rate-patch-option";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.value = value;
  checkbox.checked = checked;
  checkbox.setAttribute("aria-label", value === "ALL" ? "전체 패치" : `${value} 패치`);
  checkbox.addEventListener("change", () => onChange(checkbox.checked));
  const text = document.createElement("span");
  text.textContent = labelText;
  label.append(checkbox, text);
  return label;
}

function getAnalysisPatchPool() {
  return PatchVersionUtils.getPatches([
    ...state.records,
    ...makeLckcArchiveRecords(),
    ...getChampionRateSourceRows(),
  ]);
}

function syncAnalysisPatchSelection(patches) {
  const selection = PatchVersionUtils.syncPatchSelection(
    patches,
    selectedAnalysisPatches,
    isCustomPatchSelection,
    lastKnownLatestPatch,
  );
  selectedAnalysisPatches = selection.selectedPatches;
  isCustomPatchSelection = selection.isCustomSelection;
  lastKnownLatestPatch = selection.lastKnownLatestPatch;
}

function renderPatchFilterViews() {
  renderStats();
  renderChampionRates();
}

function setAnalysisPatchSelection(patches) {
  selectedAnalysisPatches = new Set(patches);
  isCustomPatchSelection = true;
  renderPatchFilterViews();
}

function toggleAnalysisPatch(patch, checked) {
  if (checked) selectedAnalysisPatches.add(patch);
  else selectedAnalysisPatches.delete(patch);
  isCustomPatchSelection = true;
  renderPatchFilterViews();
}

function resetAnalysisPatchSelection() {
  const patches = getAnalysisPatchPool();
  syncAnalysisPatchSelection(patches);
  isCustomPatchSelection = false;
  selectedAnalysisPatches = new Set(PatchVersionUtils.getLatestPatches(patches));
  renderPatchFilterViews();
}

function createLatestPatchesButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "champion-rate-other-patches";
  button.textContent = "최신 5개";
  button.setAttribute("aria-label", "최신 5개 패치 선택");
  button.addEventListener("click", resetAnalysisPatchSelection);
  return button;
}

function renderStats() {
  const content = $("stats-content");
  const viewLabels = { draft: "밴픽", pick: "밴픽지표", objectives: "오브젝트지표" };
  document.querySelectorAll("[data-stats-view]").forEach((button) => {
    const active = button.dataset.statsView === statsActiveView;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  content.setAttribute("aria-label", viewLabels[statsActiveView]);
  const teamFilter = $("stats-team-filter");
  const selectedTeam = teamFilter.value || "ALL";
  const allRecords = [...state.records, ...makeLckcArchiveRecords()];
  const availableLeagueFilters = analysisLeagueFiltersForMode();
  const availableLeagues = availableLeagueFilters.map(({ value }) => value);
  if (!statsLeagues) statsLeagues = new Set(ANALYSIS_LEAGUE_FILTERS.map(({ value }) => value));
  const selectedLeagues = availableLeagues.filter((league) => statsLeagues.has(league));
  const allLeaguesSelected = selectedLeagues.length === availableLeagues.length;
  const selectedLeagueSet = new Set(selectedLeagues);
  const leagueRecords = allRecords.filter((record) => selectedLeagueSet.has(recordLeague(record)));
  const patches = getAnalysisPatchPool();
  syncAnalysisPatchSelection(patches);
  const recentPatches = patches.slice(0, 5);
  const otherPatches = patches.slice(5);
  const allPatchesSelected = patches.every((patch) => selectedAnalysisPatches.has(patch));
  const recentPatchList = $("stats-patch-list");
  const otherPatchList = $("stats-other-patch-list");
  const otherPatchesButton = $("stats-other-patches");
  const leagueFilters = $("stats-league-filter");
  leagueFilters.replaceChildren();
  [
    { value: "ALL", label: "전체" },
    ...availableLeagueFilters,
  ].forEach(({ value, label }) => {
    const active = value === "ALL" ? allLeaguesSelected : statsLeagues.has(value);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `champion-rate-league-button${active ? " active" : ""}`;
    button.dataset.statsLeague = value;
    button.setAttribute("aria-pressed", String(active));
    button.textContent = label;
    leagueFilters.appendChild(button);
  });
  recentPatchList.replaceChildren(createPatchOption("ALL", "전체", allPatchesSelected, (checked) => {
    setAnalysisPatchSelection(checked ? patches : []);
  }));
  recentPatches.forEach((patch) => {
    recentPatchList.appendChild(createPatchOption(patch, patch, selectedAnalysisPatches.has(patch), (checked) => {
      toggleAnalysisPatch(patch, checked);
    }));
  });
  if (recentPatches.length) {
    const trailingGroup = document.createElement("span");
    trailingGroup.className = "champion-rate-patch-trailing";
    trailingGroup.append(recentPatchList.lastElementChild, otherPatchesButton);
    recentPatchList.appendChild(trailingGroup);
  } else {
    recentPatchList.appendChild(otherPatchesButton);
  }
  recentPatchList.appendChild(createLatestPatchesButton());
  otherPatchList.replaceChildren(...otherPatches.map((patch) => createPatchOption(patch, patch, selectedAnalysisPatches.has(patch), (checked) => {
    toggleAnalysisPatch(patch, checked);
  })));
  otherPatchesButton.hidden = otherPatches.length === 0;
  otherPatchesButton.textContent = statsOtherPatchesOpen ? "그 외 패치 접기" : `그 외 패치 (${otherPatches.length})`;
  otherPatchesButton.setAttribute("aria-expanded", String(statsOtherPatchesOpen));
  otherPatchList.hidden = !statsOtherPatchesOpen;
  const teams = [...new Set(leagueRecords.flatMap((record) => [
    record.blueTeamName || record.ourTeam,
    record.redTeamName || record.opponentTeam,
  ]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  teamFilter.replaceChildren(new Option("전체 팀", "ALL"), ...teams.map((team) => new Option(team, team)));
  teamFilter.value = teams.includes(selectedTeam) || selectedTeam === "ALL" ? selectedTeam : "ALL";
  const selectedSide = $("stats-side-filter").value;
  const selectedPick = $("stats-pick-filter").value;
  const filtered = leagueRecords.filter((record) => {
    const blueTeam = record.blueTeamName || (teamSide(record, record.ourTeam) === "BLUE" ? record.ourTeam : record.opponentTeam);
    const redTeam = record.redTeamName || (blueTeam === record.ourTeam ? record.opponentTeam : record.ourTeam);
    if (selectedTeam !== "ALL" && selectedTeam !== blueTeam && selectedTeam !== redTeam) return false;
    if (!allPatchesSelected && !selectedAnalysisPatches.has(PatchVersionUtils.normalizePatchVersion(record.patchVersion))) return false;
    if ($("stats-game-filter").value === "1" && !isMatchOpeningGame(record.gameNumber)) return false;
    if ($("stats-type-filter").value !== "ALL" && ($("stats-type-filter").value !== (record.matchType || "스크림"))) return false;
    return true;
  });
  const records = filtered.flatMap((record) => statsTeamsForRecord(record, selectedTeam, selectedSide)
    .map((team) => ({ record, team })))
    .filter(({ record, team }) => (
      (selectedPick === "ALL" || teamPickRole(record, team) === selectedPick)
      && (selectedSide === "ALL" || teamSide(record, team) === selectedSide)
    ));
  const outcomes = records.map(({ record, team }) => outcomeForTeam(record, team)).filter(Boolean);
  const wins = outcomes.filter((result) => result === "승").length;
  const losses = outcomes.filter((result) => result === "패").length;
  const winRate = calculateWinRate(wins, losses);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 6);
  const cutoffDate = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
  const recent = records.filter(({ record }) => record.date >= cutoffDate).map(({ record, team }) => outcomeForTeam(record, team)).filter(Boolean);
  const recentWins = recent.filter((result) => result === "승").length;
  const recentLosses = recent.filter((result) => result === "패").length;

  const kpis = document.createElement("div");
  kpis.className = "stats-kpis";
  kpis.innerHTML = [
    statCard("필터 세트", records.length),
    statCard("승률", `${winRate}<small>%</small>`),
    statCard("전체 전적", `${wins}<small>승 · ${losses} 패</small>`),
    statCard("최근 7일", `${recentWins}<small>승 · ${recentLosses} 패</small>`),
  ].join("");
  content.replaceChildren(kpis);
  if (!records.length) {
    const empty = document.createElement("section");
    empty.className = "panel empty-state stats-empty";
    empty.innerHTML = '<span class="empty-state-icon">⌁</span><strong>조건에 맞는 밴픽 기록이 없습니다.</strong><span>필터를 바꾸거나 밴픽 보드에서 기록을 저장해 주세요.</span><button class="button button-outline" data-go-draft>밴픽 시작하기</button>';
    content.appendChild(empty);
    return;
  }
  if (statsActiveView === "pick") {
    content.appendChild(renderPickMetrics(records));
    return;
  }
  if (statsActiveView === "objectives") {
    content.appendChild(renderObjectiveMetrics(records, selectedTeam));
    return;
  }

  const ownBans = new Map();
  const receivedBans = new Map();
  const firstPickLanes = new Map();
  const secondPickLanes = new Map();
  const topThreeLanes = new Map();
  const firstVsSecond = new Map();
  const sideResults = new Map([["블루 승", 0], ["블루 패", 0], ["레드 승", 0], ["레드 패", 0]]);
  records.forEach(({ record, team }) => {
    const side = teamSide(record, team);
    if (!side) return;
    const oppositeSide = side === "BLUE" ? "RED" : "BLUE";
    const actions = Array.isArray(record.actions) ? record.actions : [];
    const teamPicks = actions.filter((entry) => entry?.kind === "PICK" && entry.team === side);
    const bansFor = (actionSide) => actions.filter((entry) => entry?.kind === "BAN" && !entry.noBan && entry.team === actionSide).slice(0, 3);
    bansFor(side).forEach((entry) => addCount(ownBans, championById(entry.id)?.name || entry.id));
    bansFor(oppositeSide).forEach((entry) => addCount(receivedBans, championById(entry.id)?.name || entry.id));
    const role = teamPickRole(record, team);
    teamPicks.forEach((entry) => addCount(firstVsSecond, `${laneLabel(entry)} · ${role}`));
    teamPicks.slice(0, 3).forEach((entry, index) => {
      const lane = laneLabel(entry);
      addCount(topThreeLanes, `${index + 1}픽 · ${lane}`);
    });
    if (role === "선픽" && teamPicks[0]) addCount(firstPickLanes, laneLabel(teamPicks[0]));
    if (role === "후픽") teamPicks.slice(0, 2).forEach((entry) => addCount(secondPickLanes, laneLabel(entry)));
    const outcome = outcomeForTeam(record, team);
    if (outcome) addCount(sideResults, `${side === "BLUE" ? "블루" : "레드"} ${outcome}`);
  });

  const panels = document.createElement("div");
  panels.className = "stats-grid";
  panels.append(
    makeBarPanel("OWN BANS · FIRST 3", "주로 하는 1~3밴", ownBans),
    makeBarPanel("BANS AGAINST · FIRST 3", "주로 당하는 1~3밴", receivedBans),
    makeBarPanel("FIRST PICK", "선픽일 때 1픽 포지션", firstPickLanes),
    makeBarPanel("SECOND PICK", "후픽일 때 1·2픽 포지션", secondPickLanes),
    makeBarPanel("PICK POSITIONS · FIRST 3", "1~3픽 포지션 빈도", topThreeLanes),
    makeBarPanel("POSITION · PICK ROLE", "포지션별 선픽·후픽 선호도", firstVsSecond),
    makeBarPanel("SIDE RECORD", "진영별 승패", sideResults),
  );
  content.appendChild(panels);
  const recordPanel = document.createElement("section");
  recordPanel.className = "panel analysis-records";
  const heading = document.createElement("h2");
  heading.textContent = `밴픽 기록 보기 · ${allLeaguesSelected ? "전체 리그" : selectedLeagues.map(analysisLeagueLabel).join(" · ") || "리그 미선택"}`;
  recordPanel.appendChild(heading);
  const recordList = [...new Set(records.map(({ record }) => record))];
  if (selectedLeagues.length === 1 && selectedLeagues[0] === "INTERNATIONAL") {
    recordList.sort(compareInternationalTournamentRecords);
  }
  recordList.forEach((record) => {
    const item = document.createElement("details");
    item.className = "analysis-record";
    const summary = document.createElement("summary");
    const tournamentDetails = internationalTournamentDetails(record);
    const tournamentLabel = tournamentDetails?.displayName
      || analysisLeagueLabel(record.league)
      || (record.source === "LCKC" ? "LCK CL" : record.matchType || "스크림");
    summary.replaceChildren(
      document.createTextNode(`${record.date || "날짜 없음"} · ${tournamentLabel}`),
    );
    if (tournamentDetails?.stage) {
      const stageBadge = document.createElement("span");
      stageBadge.className = "international-stage-badge";
      stageBadge.textContent = tournamentDetails.stage;
      summary.append(" ", stageBadge);
    }
    summary.append(` · GAME ${record.gameNumber || 1} · ${record.ourTeam || "우리 팀"} vs ${record.opponentTeam || "상대 팀"}`);
    item.append(summary, makeRecordDetails(record));
    recordPanel.appendChild(item);
  });
  content.appendChild(recordPanel);
}

function emptyStatsCounts() {
  return { wins: 0, losses: 0 };
}

function addStatsOutcome(counts, outcome) {
  if (outcome === "승") counts.wins += 1;
  if (outcome === "패") counts.losses += 1;
}

function statsRateCell(counts) {
  const total = counts.wins + counts.losses;
  if (!total) return { text: "—", className: "stats-rate-empty" };
  const rate = counts.wins / total * 100;
  const className = rate > 50 ? "stats-rate-positive" : rate < 50 ? "stats-rate-negative" : "stats-rate-even";
  return { text: `${rate.toFixed(2)}%`, className };
}

function statsOutcomeCells(counts) {
  return [counts.wins, counts.losses, statsRateCell(counts)];
}

function makeStatsMetricPanel(title, headers, rows, emptyMessage = "조건에 맞는 기록이 없습니다.") {
  const panel = document.createElement("section");
  panel.className = "panel stats-metric-panel";
  const heading = document.createElement("h2");
  heading.textContent = title;
  panel.appendChild(heading);
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "stats-table-empty";
    empty.textContent = emptyMessage;
    panel.appendChild(empty);
    return panel;
  }

  const wrap = document.createElement("div");
  wrap.className = "stats-table-wrap";
  const table = document.createElement("table");
  table.className = "stats-metric-table";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  headers.forEach((label) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    headerRow.appendChild(cell);
  });
  thead.appendChild(headerRow);
  const tbody = document.createElement("tbody");
  rows.forEach((rowData) => {
    const row = document.createElement("tr");
    const values = Array.isArray(rowData) ? rowData : rowData.cells;
    if (!Array.isArray(rowData) && rowData.className) row.className = rowData.className;
    values.forEach((value) => {
      const cell = document.createElement("td");
      if (value && typeof value === "object" && "text" in value) {
        cell.className = value.className || "";
        cell.textContent = String(value.text);
      } else {
        cell.textContent = String(value);
      }
      row.appendChild(cell);
    });
    tbody.appendChild(row);
  });
  table.append(thead, tbody);
  wrap.appendChild(table);
  panel.appendChild(wrap);
  return panel;
}

function renderPickMetrics(records) {
  const grid = document.createElement("div");
  grid.className = "stats-metric-grid";
  const setSideStats = new Map();
  const positionSideStats = new Map();
  records.forEach(({ record, team }) => {
    const outcome = outcomeForTeam(record, team);
    const side = teamSide(record, team);
    if (!outcome || !side) return;
    const round = ((Math.max(1, Number(record.gameNumber) || 1) - 1) % 3) + 1;
    const setKey = `${round}|${side}`;
    if (!setSideStats.has(setKey)) setSideStats.set(setKey, emptyStatsCounts());
    addStatsOutcome(setSideStats.get(setKey), outcome);

    const actions = Array.isArray(record.actions) ? record.actions : [];
    actions.forEach((entry, pickIndex) => {
      if (entry?.kind !== "PICK" || entry.team !== side) return;
      const lane = normalizeLane(entry.lane);
      const laneInfo = LANES.find((candidate) => candidate.id === lane);
      const pickRole = positionPickOrder(actions, side, lane, pickIndex);
      if (!laneInfo || !pickRole) return;
      const key = `${laneInfo.id}|${pickRole}|${side}`;
      if (!positionSideStats.has(key)) positionSideStats.set(key, emptyStatsCounts());
      addStatsOutcome(positionSideStats.get(key), outcome);
    });
  });

  const setRows = [];
  for (let round = 1; round <= 3; round += 1) {
    const integrated = emptyStatsCounts();
    ["BLUE", "RED"].forEach((side) => {
      const counts = setSideStats.get(`${round}|${side}`) || emptyStatsCounts();
      integrated.wins += counts.wins;
      integrated.losses += counts.losses;
    });
    setRows.push([`${round}세트`, "통합", ...statsOutcomeCells(integrated)]);
    ["BLUE", "RED"].forEach((side) => {
      const counts = setSideStats.get(`${round}|${side}`) || emptyStatsCounts();
      setRows.push({
        className: side === "RED" ? "stats-metric-group-end" : "",
        cells: [`${round}세트`, side === "BLUE" ? "블루" : "레드", ...statsOutcomeCells(counts)],
      });
    });
  }
  grid.appendChild(makeStatsMetricPanel(
    "피어리스 세트 · 진영별 승률",
    ["세트", "진영", "승", "패", "승률"],
    setRows,
  ));

  const positionRows = [];
  LANES.forEach(({ id, label }) => {
    ["선픽", "후픽"].forEach((pickRole) => {
      const blue = positionSideStats.get(`${id}|${pickRole}|BLUE`) || emptyStatsCounts();
      const red = positionSideStats.get(`${id}|${pickRole}|RED`) || emptyStatsCounts();
      positionRows.push({
        className: pickRole === "후픽" ? "stats-metric-group-end" : "",
        cells: [label, pickRole, ...statsOutcomeCells(blue), ...statsOutcomeCells(red)],
      });
    });
  });
  grid.appendChild(makeStatsMetricPanel(
    "포지션 · 진영별 선후픽 승률",
    ["포지션", "선후픽", "블루 승", "블루 패", "블루 승률", "레드 승", "레드 패", "레드 승률"],
    positionRows,
  ));

  grid.append(
    renderPositionPickOrderPanel(records, "선픽"),
    renderPositionPickOrderPanel(records, "후픽"),
  );
  return grid;
}

function positionPickOrder(actions, side, lane, ownIndex) {
  if (!lane) return null;
  const opponentIndex = actions.findIndex((entry) => (
    entry?.kind === "PICK"
    && entry.team !== side
    && normalizeLane(entry.lane) === lane
  ));
  if (opponentIndex < 0) return null;
  return ownIndex < opponentIndex ? "선픽" : "후픽";
}

function renderPositionPickOrderPanel(records, teamPickRoleFilter) {
  const countsByPosition = new Map();
  records.forEach(({ record, team }) => {
    if (teamPickRole(record, team) !== teamPickRoleFilter) return;
    const outcome = outcomeForTeam(record, team);
    const side = teamSide(record, team);
    const actions = Array.isArray(record.actions) ? record.actions : [];
    if (!outcome || !side) return;
    actions.forEach((entry, ownIndex) => {
      if (entry?.kind !== "PICK" || entry.team !== side) return;
      const lane = normalizeLane(entry.lane);
      const laneInfo = LANES.find((candidate) => candidate.id === lane);
      if (!laneInfo) return;
      const pickOrder = positionPickOrder(actions, side, lane, ownIndex);
      if (!pickOrder) return;
      const key = `${lane}|${pickOrder}`;
      if (!countsByPosition.has(key)) countsByPosition.set(key, emptyStatsCounts());
      addStatsOutcome(countsByPosition.get(key), outcome);
    });
  });

  const rows = LANES.map(({ id, label }) => {
    const first = countsByPosition.get(`${id}|선픽`) || emptyStatsCounts();
    const second = countsByPosition.get(`${id}|후픽`) || emptyStatsCounts();
    return [label, ...statsOutcomeCells(first), ...statsOutcomeCells(second)];
  });
  return makeStatsMetricPanel(
    `${teamPickRoleFilter} 경기 · 포지션별 선후픽 승률`,
    ["포지션", "선픽 승", "선픽 패", "선픽 승률", "후픽 승", "후픽 패", "후픽 승률"],
    rows,
  );
}

function objectiveNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function renderObjectiveMetrics(records, selectedTeam) {
  const grid = document.createElement("div");
  grid.className = "stats-metric-grid";
  const objectiveRecords = records.flatMap(({ record, team }) => {
    if (!["OE", "LCKC", "GRID"].includes(record.source)) return [];
    const side = teamSide(record, team);
    const outcome = outcomeForTeam(record, team);
    const objectives = side === "BLUE" ? record.blueObjectives : side === "RED" ? record.redObjectives : null;
    if (!side || !outcome || !objectives) return [];
    const hasObjectiveValues = Object.values(objectives).some((value) => objectiveNumber(value) !== null);
    return hasObjectiveValues ? [{ record, team, side, outcome, objectives }] : [];
  });
  if (!objectiveRecords.length) {
    const panel = document.createElement("section");
    panel.className = "panel stats-objective-notice";
    const heading = document.createElement("h2");
    heading.textContent = "Oracle’s Elixir 오브젝트 데이터가 없습니다.";
    const message = document.createElement("p");
    message.textContent = "현재 선택 조건에서 오브젝트 통계가 포함된 대회 기록을 찾지 못했습니다. 최신 Oracle’s Elixir CSV로 가져오기 스크립트를 실행한 뒤 생성된 data/lckc-2026.js를 배포해 주세요. 스크림 기록은 오브젝트 통계를 포함하지 않습니다.";
    panel.append(heading, message);
    grid.appendChild(panel);
    return grid;
  }

  const scopes = [
    { label: selectedTeam === "ALL" ? "전체 팀" : selectedTeam, side: null },
    { label: "블루 진영", side: "BLUE" },
    { label: "레드 진영", side: "RED" },
  ];
  const voidGrubCounts = [...new Set(objectiveRecords
    .map(({ objectives }) => objectiveNumber(objectives.voidGrubs))
    .filter((value) => value !== null))]
    .sort((a, b) => a - b);
  const voidGrubRows = voidGrubCounts.length
    ? [...new Set([0, 1, 2, 3, ...voidGrubCounts])].sort((a, b) => a - b).map((count) => {
    const cells = [String(count)];
    scopes.forEach((scope) => {
      const matches = objectiveRecords.filter(({ objectives, side }) => (
        (scope.side === null || side === scope.side) && objectiveNumber(objectives.voidGrubs) === count
      ));
      cells.push(...statsOutcomeCells(statsCountsForRecords(matches)));
    });
    return cells;
    })
    : [];
  grid.appendChild(makeStatsMetricPanel(
    "유충 획득 수별 승률",
    ["유충 수", ...scopes.flatMap(({ label }) => [`${label} 승`, "패", "승률"])],
    voidGrubRows,
    "Oracle’s Elixir에서 유충 획득 수를 제공하지 않습니다.",
  ));

  grid.append(
    makeObjectiveAcquisitionPanel("전령 획득 여부", objectiveRecords, scopes, (objectives) => {
      const count = objectiveNumber(objectives.heralds);
      return count === null ? null : count > 0;
    }, "획득", "미획득"),
    makeObjectiveAcquisitionPanel("첫 바론 획득 여부", objectiveRecords, scopes, (objectives) => {
      const firstBaron = objectiveNumber(objectives.firstBaron);
      return firstBaron === null ? null : firstBaron > 0;
    }, "첫 바론 획득", "첫 바론 미획득"),
    makeObjectiveAcquisitionPanel("첫 용", objectiveRecords, scopes, (objectives) => {
      const firstDragon = objectiveNumber(objectives.firstDragon);
      return firstDragon === null ? null : firstDragon > 0;
    }, "첫 용 획득", "첫 용 미획득"),
    makeObjectiveAcquisitionPanel("1·2용 중 하나 이상 획득", objectiveRecords, scopes, (objectives) => {
      const dragons = objectiveNumber(objectives.dragons);
      return dragons === null ? null : dragons >= 1;
    }, "획득", "미획득"),
    makeObjectiveAcquisitionPanel("1·2용 모두 획득", objectiveRecords, scopes, (objectives) => {
      const dragons = objectiveNumber(objectives.dragons);
      return dragons === null ? null : dragons >= 2;
    }, "획득", "미획득"),
    renderFirstDragonTimePanel(objectiveRecords),
  );
  return grid;
}

function statsCountsForRecords(records) {
  const counts = emptyStatsCounts();
  records.forEach(({ outcome }) => addStatsOutcome(counts, outcome));
  return counts;
}

function makeObjectiveAcquisitionPanel(title, records, scopes, getAcquired, acquiredLabel, notAcquiredLabel) {
  if (!records.some(({ objectives }) => getAcquired(objectives) !== null)) {
    return makeStatsMetricPanel(title, ["구분", "진영", "승", "패", "승률"], [], "Oracle’s Elixir에서 이 오브젝트 지표를 제공하지 않습니다.");
  }
  const rows = [];
  [true, false].forEach((acquired) => {
    scopes.forEach((scope) => {
      const matches = records.filter(({ objectives, side }) => {
        if (scope.side && side !== scope.side) return false;
        const value = getAcquired(objectives);
        return value !== null && value === acquired;
      });
      rows.push([
        acquired ? acquiredLabel : notAcquiredLabel,
        scope.label,
        ...statsOutcomeCells(statsCountsForRecords(matches)),
      ]);
    });
  });
  return makeStatsMetricPanel(title, ["구분", "진영", "승", "패", "승률"], rows);
}

function renderFirstDragonTimePanel(records) {
  const rows = [];
  [
    { label: "전체", side: null },
    { label: "블루 진영", side: "BLUE" },
    { label: "레드 진영", side: "RED" },
  ].forEach((scope) => {
    const times = records
      .filter(({ side }) => scope.side === null || side === scope.side)
      .map(({ objectives }) => objectiveNumber(objectives.firstDragonTimeMinutes))
      .filter((value) => value !== null);
    const average = times.length
      ? `${(times.reduce((sum, value) => sum + value, 0) / times.length).toFixed(1)}분`
      : "—";
    rows.push([scope.label, average]);
  });
  const panel = makeStatsMetricPanel("첫 용 평균 획득 시간", ["진영", "평균"], rows);
  const note = document.createElement("p");
  note.className = "stats-table-note";
  note.textContent = "현재 Oracle’s Elixir 팀 통계 CSV에는 첫 용 획득 시각이 없어 평균을 계산할 수 없습니다.";
  panel.appendChild(note);
  return panel;
}

function statsTeamsForRecord(record, selectedTeam, selectedSide) {
  if (selectedTeam !== "ALL") return [selectedTeam];
  if (!["OE", "LCKC", "GRID"].includes(record.source)) return [record.ourTeam].filter(Boolean);

  const blueTeam = record.blueTeamName || (teamSide(record, record.ourTeam) === "BLUE" ? record.ourTeam : record.opponentTeam);
  const redTeam = record.redTeamName || (blueTeam === record.ourTeam ? record.opponentTeam : record.ourTeam);
  if (selectedSide === "BLUE") return [blueTeam].filter(Boolean);
  if (selectedSide === "RED") return [redTeam].filter(Boolean);
  return [blueTeam, redTeam].filter(Boolean);
}

function recordLeague(record) {
  if (record.matchType === "스크림" || !record.source) return scrimLeagueForTier(leagueModeForRecord(record));
  return analysisLeagueCategory(record.league, record.date);
}

const INTERNATIONAL_QUALIFIER_PATTERN = /\bqualifier(?:s)?\b|\bqualifying\b|\bqualification(?:s)?\b/;
const INTERNATIONAL_REGIONAL_EVENT_PATTERN = /\b(?:emea|americas|north america|south america|apac|asia pacific|cblol)\b/;
const INTERNATIONAL_PLAY_IN_PATTERN = /\bplay ins?\b/;
const INTERNATIONAL_STAGE_RULES = [
  {
    stage: "8강",
    order: 3,
    patterns: [/\bquarter\s*finals?\b/, /8강/],
  },
  {
    stage: "준결승",
    order: 4,
    patterns: [/\bsemi\s*finals?\b/, /준\s*결승/, /4\s*강/],
  },
  {
    stage: "결승전",
    order: 5,
    patterns: [/\bgrand\s+finals?\b/, /\bfinals?\b/, /결승\s*전?/],
  },
  {
    stage: "플레이인",
    order: 0,
    patterns: [/\bplay ins?\b/, /플레이\s*인/],
  },
  {
    stage: "스위스 스테이지",
    order: 1,
    patterns: [/\bswiss(?: stage)?\b/, /스위스/],
  },
  {
    stage: "그룹 스테이지",
    order: 2,
    patterns: [/\bgroup(?: stage)?\b/, /그룹/],
  },
  {
    stage: "플레이오프",
    order: 3,
    patterns: [/\bplay\s*offs?\b/, /\bknock\s*out\b/, /플레이\s*오프/, /브래킷/],
  },
];

function normalizedTournamentName(value) {
  return String(value || "")
    .toLocaleLowerCase("en")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9가-힣]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function parseTournamentAndStage(value) {
  const normalized = normalizedTournamentName(value);
  const rule = INTERNATIONAL_STAGE_RULES.find(({ patterns }) => (
    patterns.some((pattern) => pattern.test(normalized))
  ));
  if (!rule) return { tournamentName: normalized, stage: "" };

  const tournamentName = rule.patterns.reduce((name, pattern) => {
    const globalPattern = new RegExp(pattern.source, `${pattern.flags.replace(/g/g, "")}g`);
    return name.replace(globalPattern, " ");
  }, normalized).replace(/\s+/g, " ").trim();
  return { tournamentName, stage: rule.stage };
}

function matchAllowedInternationalTournament(tournamentName, date = "") {
  const name = normalizedTournamentName(tournamentName);
  if (!name) return null;
  const tournamentNameOnly = parseTournamentAndStage(name).tournamentName;
  const nameTokens = new Set(tournamentNameOnly.split(" "));
  const tournament = ALLOWED_INTERNATIONAL_TOURNAMENTS.find(({ aliases, patterns }) => (
    aliases.some((alias) => nameTokens.has(alias))
      || patterns.some((pattern) => pattern.test(tournamentNameOnly))
  ));
  if (!tournament) return null;

  const isQualifier = INTERNATIONAL_QUALIFIER_PATTERN.test(name)
    || (["EWC", "WSCI"].includes(tournament.league) && INTERNATIONAL_REGIONAL_EVENT_PATTERN.test(name))
    || (INTERNATIONAL_PLAY_IN_PATTERN.test(name) && INTERNATIONAL_REGIONAL_EVENT_PATTERN.test(name));
  if (!INCLUDE_INTERNATIONAL_QUALIFIERS && isQualifier) {
    return { ...tournament, allowed: false };
  }

  const namedYear = name.match(/\b(?:19|20)\d{2}\b/);
  const dateYear = String(date || "").match(/\b(?:19|20)\d{2}\b/);
  const year = Number(namedYear?.[0] || dateYear?.[0]) || null;
  if ((tournament.minYear && (!year || year < tournament.minYear))
    || (tournament.maxYear && (!year || year > tournament.maxYear))) {
    return { ...tournament, allowed: false };
  }
  return { ...tournament, allowed: true };
}

function internationalTournamentDetails(record) {
  if (!record || typeof record !== "object") return null;
  const tournamentNames = [
    record.tournamentName,
    record.seriesName,
    record.eventName,
    record.matchName,
    record.tournament,
    record.sourceLeague,
    record.league,
  ]
    .filter((value) => typeof value === "string" && value.trim());
  let tournament = null;
  let matchedName = "";
  for (const value of tournamentNames) {
    const candidate = matchAllowedInternationalTournament(value, record.date);
    if (candidate) {
      tournament = candidate;
      matchedName = value;
      break;
    }
  }
  if (!tournament || !tournament.allowed) return null;

  const explicitStage = [
    record.stage,
    record.stageName,
    record.tournamentStage,
    record.seriesStage,
    record.round,
    record.roundName,
  ]
    .find((value) => typeof value === "string" && value.trim());
  const parsed = parseTournamentAndStage([matchedName, explicitStage].filter(Boolean).join(" "));
  const stage = explicitStage
    ? parseTournamentAndStage(explicitStage).stage || parsed.stage
    : parsed.stage;
  return {
    displayName: tournament.displayName,
    stage,
    order: tournament.order,
    stageOrder: INTERNATIONAL_STAGE_RULES.find((rule) => rule.stage === stage)?.order ?? -1,
    allowed: tournament.allowed,
  };
}

function compareInternationalTournamentRecords(left, right) {
  const leftDetails = internationalTournamentDetails(left);
  const rightDetails = internationalTournamentDetails(right);
  if (!leftDetails || !rightDetails) return 0;
  return leftDetails.order - rightDetails.order
    || leftDetails.stageOrder - rightDetails.stageOrder
    || String(right.date || "").localeCompare(String(left.date || ""));
}

function analysisLeagueCategory(league, date = "") {
  const value = String(league || "").trim();
  if (value === "LCK" || value === "LCK CL" || value === "LPL"
    || value === "INTERNATIONAL"
    || value === LCK_SCRIM_LEAGUE || value === KRX_CL_SCRIM_LEAGUE) return value;
  const tournament = matchAllowedInternationalTournament(value, date);
  if (tournament) return tournament.allowed ? "INTERNATIONAL" : "";
  if (value === "KeSPA Cup") return "LCK";
  return "";
}

function makeKrxScrimChampionRows(includeMatchupMetadata = false) {
  const lanePositions = { TOP: "top", JUNGLE: "jng", MID: "mid", ADC: "adc", SUPPORT: "sup" };
  return state.records
    .filter((record) => ["LCK", "LCK CL"].includes(leagueModeForRecord(record)))
    .flatMap((record) => {
      const picks = (Array.isArray(record.actions) ? record.actions : [])
        .filter((entry) => entry?.kind === "PICK" && entry.id && entry.team);
      return picks.flatMap((entry) => {
        const position = lanePositions[entry.lane];
        const team = entry.team === "BLUE"
          ? record.blueTeamName || record.ourTeam
          : record.redTeamName || record.opponentTeam;
        const outcome = outcomeForTeam(record, team);
        if (!position || !team || !outcome) return [];
        const opponent = picks.find((pick) => pick.team !== entry.team && pick.lane === entry.lane);
        const pickRole = teamPickRole(record, team);
        return [{
          id: record.id,
          ...(includeMatchupMetadata ? { date: record.date || "", team, side: entry.team } : {}),
          game: Number(record.gameNumber) || 1,
          league: scrimLeagueForTier(leagueModeForRecord(record)),
          sourceLeague: leagueModeForRecord(record),
          patch: record.patchVersion,
          position,
          champion: entry.id,
          opponentChampion: opponent?.id || "",
          pickRole: pickRole === "선픽" ? "FIRST" : pickRole === "후픽" ? "SECOND" : "",
          won: outcome === "승",
          hasPlayerStats: false,
        }];
      });
    });
}

function getChampionRateSourceRows(includeMatchupMetadata = false) {
  const playerRows = Array.isArray(window.LCKC2026_PLAYER_DATA) ? window.LCKC2026_PLAYER_DATA : [];
  const officialRows = playerRows.flatMap((row) => {
    const league = analysisLeagueCategory(row.league, row.date);
    return league ? [{ ...row, sourceLeague: row.league, league }] : [];
  });
  return [
    ...officialRows,
    ...makeKrxScrimChampionRows(includeMatchupMetadata),
  ];
}

function playerNameForRow(row) {
  return window.PlayerMatchup.playerNameForRow(row);
}

function playerNameKey(name) {
  return window.PlayerMatchup.playerNameKey(name);
}

function playerMatchupPositionKey(row) {
  return window.PlayerMatchup.playerMatchupPositionKey(row);
}

function playerMatchupSideKey(row) {
  return window.PlayerMatchup.playerMatchupSideKey(row);
}

function opponentPlayerNameForRow(row) {
  return window.PlayerMatchup.opponentPlayerNameForRow(row);
}

function playerMatchupOpponentForRow(row, rowsByMatchPosition) {
  return window.PlayerMatchup.playerMatchupOpponentForRow(row, rowsByMatchPosition);
}

function rosterPlayersForTeam(team) {
  return window.PlayerMatchup.rosterPlayersForTeam(team.league, team.code);
}

function allRosterPlayerKeys() {
  return window.PlayerMatchup.allRosterPlayerKeys();
}

function sortPlayerMatchupNames(names) {
  return window.PlayerMatchup.sortPlayerNames(names);
}

function championDisplayName(id) {
  return id ? championById(id)?.name || id : "—";
}

function createPlayerMatchupChampionImage(id) {
  const champion = championById(id);
  const imageUrl = championImageUrl(champion);
  if (!imageUrl) return null;
  const image = document.createElement("img");
  image.src = imageUrl;
  image.alt = "";
  image.loading = "lazy";
  image.addEventListener("error", () => { image.hidden = true; });
  return image;
}

function populatePlayerMatchupChampionFilter(select, matchups, side, label, selectedValue) {
  const championIds = [...new Set(matchups.map(({ playerOne, playerTwo }) => (
    side === "ONE" ? playerOne.champion : playerTwo.champion
  )))].sort((a, b) => championDisplayName(a).localeCompare(championDisplayName(b), "ko"));
  select.replaceChildren(
    new Option(`${label} 전체`, "ALL"),
    ...championIds.map((id) => new Option(championDisplayName(id), id)),
  );
  select.value = championIds.includes(selectedValue) ? selectedValue : "ALL";
}

function playerMatchupPickRole(row) {
  return row.pickRole === "FIRST" || row.pickRole === "SECOND" ? row.pickRole : "";
}

function createPlayerMatchupEmpty(message) {
  const empty = document.createElement("p");
  empty.className = "player-matchup-empty";
  empty.textContent = message;
  return empty;
}

function createPlayerMatchupTableMessage(message) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = 8;
  cell.className = "player-matchup-table-empty";
  cell.textContent = message;
  row.appendChild(cell);
  return row;
}

function createPlayerMatchupChampionCell(championId) {
  const cell = document.createElement("td");
  const content = document.createElement("span");
  content.className = "player-matchup-champion-cell";
  const image = createPlayerMatchupChampionImage(championId);
  if (image) content.appendChild(image);
  const name = document.createElement("span");
  name.textContent = championDisplayName(championId);
  content.appendChild(name);
  cell.appendChild(content);
  return cell;
}

function makePlayerMatchupScrimRows() {
  const lanePositions = { TOP: "top", JUNGLE: "jng", MID: "mid", ADC: "adc", SUPPORT: "sup" };
  return state.records.filter((record) => ["LCK", "LCK CL"].includes(leagueModeForRecord(record))).flatMap((record) => {
    const picks = (Array.isArray(record.actions) ? record.actions : [])
      .filter((entry) => entry?.kind === "PICK" && entry.id && entry.team && entry.player);
    return picks.flatMap((entry) => {
      const opponent = picks.find((pick) => pick.team !== entry.team && pick.lane === entry.lane && pick.player);
      const team = entry.team === "BLUE"
        ? record.blueTeamName || record.ourTeam
        : record.redTeamName || record.opponentTeam;
      const outcome = outcomeForTeam(record, team);
      const position = lanePositions[entry.lane];
      if (!opponent || !team || !outcome || !position) return [];
      return [{
        id: `scrim:${record.id}`,
        date: record.date || "",
        league: scrimLeagueForTier(leagueModeForRecord(record)),
        team,
        player: entry.player,
        side: entry.team,
        position,
        champion: entry.id,
        opponentChampion: opponent.id,
        pickRole: teamPickRole(record, team) === "선픽" ? "FIRST" : "SECOND",
        won: outcome === "승",
        gd15: null,
        source: "SCRIM",
      }];
    });
  });
}

function renderPlayerMatchups() {
  const officialRows = Array.isArray(window.LCKC2026_PLAYER_DATA)
    ? window.LCKC2026_PLAYER_DATA.filter((row) => ["LCK", "LCK CL"].includes(row.league)
      && playerNameForRow(row) && row.champion && row.position)
    : [];
  const scrimRows = playerMatchupIncludeScrims ? makePlayerMatchupScrimRows() : [];
  const rawSourceRows = [...officialRows, ...scrimRows];
  const rowsByMatchPosition = new Map();
  rawSourceRows.forEach((row) => {
    const key = playerMatchupPositionKey(row);
    if (!key) return;
    if (!rowsByMatchPosition.has(key)) rowsByMatchPosition.set(key, []);
    rowsByMatchPosition.get(key).push(row);
  });
  const sourceRows = rawSourceRows.map((row) => {
    const opponent = playerMatchupOpponentForRow(row, rowsByMatchPosition);
    return {
      ...row,
      opponentPlayer: opponentPlayerNameForRow(row) || (opponent ? playerNameForRow(opponent) : ""),
    };
  });
  document.querySelectorAll("[data-player-matchup-source]").forEach((button) => {
    const active = (button.dataset.playerMatchupSource === "ALL") === playerMatchupIncludeScrims;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  playerMatchupNames = sortPlayerMatchupNames([
    ...sourceRows.map(playerNameForRow),
    ...Object.values(ROSTER_2027).flatMap((league) => (
      Object.values(league).flatMap((roster) => LANES.flatMap(({ id }) => roster[id] || []))
    )),
  ]);
  playerMatchupPlayersByTeam = new Map();
  sourceRows.forEach((row) => {
    const teamKey = playerMatchupTeamKey(row.team || row.teamName);
    if (!teamKey) return;
    if (!playerMatchupPlayersByTeam.has(teamKey)) playerMatchupPlayersByTeam.set(teamKey, new Set());
    playerMatchupPlayersByTeam.get(teamKey).add(playerNameForRow(row));
  });
  const playerNames = playerMatchupNames;
  renderPlayerMatchupSuggestions();
  const playerOneInput = $("player-matchup-player-one");
  const playerTwoInput = $("player-matchup-player-two");
  const resolvePlayer = (value) => playerNames.find((name) => playerNameKey(name) === playerNameKey(value)) || "";
  const playerOne = resolvePlayer(playerOneInput.value);
  const playerTwo = resolvePlayer(playerTwoInput.value);
  const championGrid = $("player-matchup-champion-grid");
  const summary = $("player-matchup-summary");
  const tableBody = $("player-matchup-rows");
  const title = $("player-matchup-results-title");
  const playerOneChampionFilter = $("player-matchup-champion-one-filter");
  const playerTwoChampionFilter = $("player-matchup-champion-two-filter");
  const selectedOneChampion = playerOneChampionFilter.value || "ALL";
  const selectedTwoChampion = playerTwoChampionFilter.value || "ALL";
  championGrid.replaceChildren();
  summary.replaceChildren();
  tableBody.replaceChildren();

  if (!playerNames.length) {
    populatePlayerMatchupChampionFilter(playerOneChampionFilter, [], "ONE", "선수 1 챔피언", "ALL");
    populatePlayerMatchupChampionFilter(playerTwoChampionFilter, [], "TWO", "선수 2 챔피언", "ALL");
    const empty = document.createElement("section");
    empty.className = "panel player-matchup-data-notice";
    empty.appendChild(createPlayerMatchupEmpty("선수 이름 데이터가 없습니다. scripts/import-lckc-csv.ps1로 선수 이름이 포함된 OE 데이터를 다시 생성해 주세요."));
    championGrid.appendChild(empty);
    title.textContent = "선수 매치업 기록";
    tableBody.appendChild(createPlayerMatchupTableMessage("선수 이름 데이터가 준비되면 매치업을 조회할 수 있습니다."));
    return;
  }

  const playerOneRows = playerOne
    ? sourceRows.filter((row) => playerNameKey(playerNameForRow(row)) === playerNameKey(playerOne))
    : [];
  const playerTwoRows = playerTwo
    ? sourceRows.filter((row) => playerNameKey(playerNameForRow(row)) === playerNameKey(playerTwo))
    : [];
  const allMatchups = [];
  if (playerOne && playerTwo && playerNameKey(playerOne) !== playerNameKey(playerTwo)) {
    playerOneRows.forEach((rowOne) => {
      const opponent = (rowsByMatchPosition.get(playerMatchupPositionKey(rowOne)) || [])
        .find((row) => playerNameKey(playerNameForRow(row)) === playerNameKey(playerTwo)
          && playerMatchupSideKey(row) !== playerMatchupSideKey(rowOne));
      if (!opponent) return;
      allMatchups.push({ playerOne: rowOne, playerTwo: opponent });
    });
    allMatchups.sort((a, b) => String(b.playerOne.date || "").localeCompare(String(a.playerOne.date || ""))
      || String(b.playerOne.id).localeCompare(String(a.playerOne.id)));
  }
  const matchups = playerMatchupPickFilter === "ALL"
    ? allMatchups
    : allMatchups.filter(({ playerOne: row }) => playerMatchupPickRole(row) === playerMatchupPickFilter);
  populatePlayerMatchupChampionFilter(playerOneChampionFilter, allMatchups, "ONE", "선수 1 챔피언", selectedOneChampion);
  populatePlayerMatchupChampionFilter(playerTwoChampionFilter, allMatchups, "TWO", "선수 2 챔피언", selectedTwoChampion);
  const filteredMatchups = matchups.filter(({ playerOne: rowOne, playerTwo: rowTwo }) => (
    (playerOneChampionFilter.value === "ALL" || rowOne.champion === playerOneChampionFilter.value)
    && (playerTwoChampionFilter.value === "ALL" || rowTwo.champion === playerTwoChampionFilter.value)
  ));

  const aggregateChampions = (rows, key) => {
    const stats = new Map();
    rows.forEach((row) => {
      const championId = row[key];
      if (!championId) return;
      if (!stats.has(championId)) stats.set(championId, { champion: championId, games: 0, wins: 0 });
      const championStats = stats.get(championId);
      championStats.games += 1;
      championStats.wins += row.won ? 1 : 0;
    });
    return [...stats.values()].sort((a, b) => b.games - a.games || a.champion.localeCompare(b.champion, "en"));
  };
  const headToHeadOneRows = matchups.map(({ playerOne: row }) => row);
  const headToHeadTwoRows = matchups.map(({ playerTwo: row }) => row);
  const appendChampionPanel = (panelTitle, stats, side, enabled, panelKey) => {
    const panel = document.createElement("section");
    panel.className = "panel player-matchup-champion-panel";
    const panelHeading = document.createElement("div");
    panelHeading.className = "player-matchup-champion-heading";
    const heading = document.createElement("h2");
    heading.textContent = panelTitle;
    panelHeading.appendChild(heading);
    const list = document.createElement("ol");
    list.className = "player-matchup-champion-list";
    if (enabled && stats.length) {
      const visibleStats = playerMatchupExpanded[panelKey] ? stats : stats.slice(0, 5);
      visibleStats.forEach((item) => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "player-matchup-champion-button";
        const image = createPlayerMatchupChampionImage(item.champion);
        if (image) button.appendChild(image);
        const name = document.createElement("span");
        name.className = "player-matchup-champion-name";
        name.textContent = championDisplayName(item.champion);
        const record = document.createElement("span");
        record.className = "player-matchup-champion-record";
        record.textContent = `${item.games}판 - ${item.games ? (item.wins / item.games * 100).toFixed(1) : "0.0"}%`;
        if (item.games && item.wins / item.games > 0.5) record.classList.add("champion-rate-win");
        else if (item.games && item.wins / item.games < 0.5) record.classList.add("champion-rate-loss");
        button.append(name, record);
        button.addEventListener("click", () => {
          if (panelKey === "playerOne" || panelKey === "playerTwo") {
            const targetPlayer = side === "ONE" ? playerOne : playerTwo;
            openPlayerChampionGames(targetPlayer, item.champion, sourceRows, rowsByMatchPosition);
          } else {
            openPlayerMatchupDetails(item.champion, side, playerOne, playerTwo, matchups);
          }
        });
        row.appendChild(button);
        list.appendChild(row);
      });
      if (stats.length > 5) {
        const moreButton = document.createElement("button");
        moreButton.type = "button";
        moreButton.className = "player-matchup-more";
        moreButton.textContent = playerMatchupExpanded[panelKey] ? "접기" : `더보기 (${stats.length - 5})`;
        moreButton.setAttribute("aria-expanded", String(Boolean(playerMatchupExpanded[panelKey])));
        moreButton.addEventListener("click", () => {
          playerMatchupExpanded[panelKey] = !playerMatchupExpanded[panelKey];
          renderPlayerMatchups();
        });
        panelHeading.appendChild(moreButton);
      }
    } else {
      list.appendChild(createPlayerMatchupEmpty(enabled ? "기록이 없습니다." : "선수를 선택해 주세요."));
    }
    panel.append(panelHeading, list);
    championGrid.appendChild(panel);
  };

  appendChampionPanel(
    playerOne ? `${playerOne} 챔피언` : "선수 1 챔피언",
    aggregateChampions(playerOneRows, "champion"),
    "ONE",
    Boolean(playerOne),
    "playerOne",
  );
  appendChampionPanel(
    playerTwo ? `${playerTwo} 챔피언` : "선수 2 챔피언",
    aggregateChampions(playerTwoRows, "champion"),
    "TWO",
    Boolean(playerTwo),
    "playerTwo",
  );
  appendChampionPanel(
    playerOne && playerTwo ? `${playerOne} 챔피언 vs ${playerTwo}` : "선수 1 챔피언 vs 선수 2",
    aggregateChampions(headToHeadOneRows, "champion"),
    "ONE",
    Boolean(playerOne && playerTwo),
    "playerOneVsTwo",
  );
  appendChampionPanel(
    playerOne && playerTwo ? `${playerTwo} 챔피언 vs ${playerOne}` : "선수 2 챔피언 vs 선수 1",
    aggregateChampions(headToHeadTwoRows, "champion"),
    "TWO",
    Boolean(playerOne && playerTwo),
    "playerTwoVsOne",
  );

  document.querySelectorAll("[data-player-matchup-pick]").forEach((button) => {
    const active = button.dataset.playerMatchupPick === playerMatchupPickFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  title.textContent = playerOne && playerTwo ? `${playerOne} vs ${playerTwo}` : "선수 매치업 기록";
  if (!playerOne || !playerTwo) {
    tableBody.appendChild(createPlayerMatchupTableMessage("선수 1과 선수 2를 선택하면 맞대결 기록이 표시됩니다."));
    return;
  }
  if (playerNameKey(playerOne) === playerNameKey(playerTwo)) {
    tableBody.appendChild(createPlayerMatchupTableMessage("서로 다른 선수를 선택해 주세요."));
    return;
  }

  const wins = filteredMatchups.filter(({ playerOne: row }) => row.won).length;
  const losses = filteredMatchups.length - wins;
  const goldDiffRows = filteredMatchups.map(({ playerOne: row }) => row.gd15)
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map(Number)
    .filter(Number.isFinite);
  const averageGoldDiff = goldDiffRows.length
    ? goldDiffRows.reduce((total, value) => total + value, 0) / goldDiffRows.length
    : null;
  [
    ["횟수", `${filteredMatchups.length}회`],
    ["승수", `${wins}승`],
    ["패수", `${losses}패`],
    ["승률", filteredMatchups.length ? `${(wins / filteredMatchups.length * 100).toFixed(1)}%` : "—"],
    ["평균 GD@15", averageGoldDiff === null ? "—" : `${averageGoldDiff > 0 ? "+" : ""}${averageGoldDiff.toFixed(0)}`],
  ].forEach(([label, value]) => {
    const item = document.createElement("div");
    item.className = "player-matchup-stat";
    const caption = document.createElement("span");
    caption.textContent = label;
    const result = document.createElement("strong");
    result.textContent = value;
    if (label === "승률" && filteredMatchups.length) {
      if (wins / filteredMatchups.length > 0.5) result.classList.add("champion-rate-win");
      else if (wins / filteredMatchups.length < 0.5) result.classList.add("champion-rate-loss");
    }
    item.append(caption, result);
    summary.appendChild(item);
  });
  if (!filteredMatchups.length) {
    tableBody.appendChild(createPlayerMatchupTableMessage(matchups.length
      ? "선택한 챔피언 조건에 맞는 맞대결 기록이 없습니다."
      : "선택한 선수 간 맞대결 기록이 없습니다."));
    return;
  }
  filteredMatchups.forEach(({ playerOne: rowOne, playerTwo: rowTwo }) => {
    const row = document.createElement("tr");
    const result = rowOne.won ? "승" : "패";
    const role = playerMatchupPickRole(rowOne);
    const goldDiff = rowOne.gd15 === null || rowOne.gd15 === undefined || rowOne.gd15 === ""
      ? null
      : Number(rowOne.gd15);
    const date = document.createElement("td");
    date.textContent = rowOne.date || "날짜 없음";
    const playerOneCell = document.createElement("td");
    playerOneCell.textContent = playerOne;
    const playerTwoCell = document.createElement("td");
    playerTwoCell.textContent = playerTwo;
    const roleCell = document.createElement("td");
    roleCell.textContent = role === "FIRST" ? "선픽" : role === "SECOND" ? "후픽" : "—";
    const goldDiffCell = document.createElement("td");
    goldDiffCell.textContent = goldDiff !== null && Number.isFinite(goldDiff)
      ? `${goldDiff > 0 ? "+" : ""}${goldDiff.toFixed(0)}`
      : "—";
    const resultCell = document.createElement("td");
    resultCell.textContent = result;
    resultCell.className = result === "승" ? "champion-rate-win" : "champion-rate-loss";
    row.append(
      date,
      playerOneCell,
      createPlayerMatchupChampionCell(rowOne.champion),
      playerTwoCell,
      createPlayerMatchupChampionCell(rowTwo.champion),
      roleCell,
      goldDiffCell,
      resultCell,
    );
    tableBody.appendChild(row);
  });
}

function openPlayerMatchupDetails(championId, side, playerOne, playerTwo, matchups) {
  const targetPlayer = side === "ONE" ? playerOne : playerTwo;
  const opponentPlayer = side === "ONE" ? playerTwo : playerOne;
  const relevantMatches = matchups.filter(({ playerOne: rowOne, playerTwo: rowTwo }) => (
    (side === "ONE" ? rowOne.champion : rowTwo.champion) === championId
  ));
  $("player-matchup-modal-title").textContent = `${targetPlayer} · ${championDisplayName(championId)} vs ${opponentPlayer}`;
  const content = $("player-matchup-modal-content");
  content.replaceChildren();
  if (!relevantMatches.length) {
    content.appendChild(createPlayerMatchupEmpty("선택한 챔피언으로 맞붙은 기록이 없습니다."));
  } else {
    const table = document.createElement("table");
    table.className = "player-matchup-table";
    const head = document.createElement("thead");
    const header = document.createElement("tr");
    ["날짜", playerOne, "챔피언", playerTwo, "챔피언", "승패", "GD@15"].forEach((label) => {
      const cell = document.createElement("th");
      cell.textContent = label;
      header.appendChild(cell);
    });
    head.appendChild(header);
    const body = document.createElement("tbody");
    relevantMatches.forEach(({ playerOne: rowOne, playerTwo: rowTwo }) => {
      const row = document.createElement("tr");
      const targetWon = side === "ONE" ? rowOne.won : rowTwo.won;
      const result = targetWon ? "승" : "패";
      const goldDiff = Number(side === "ONE" ? rowOne.gd15 : rowTwo.gd15);
      [
        rowOne.date || "날짜 없음",
        playerOne,
        rowOne.champion,
        playerTwo,
        rowTwo.champion,
        result,
        Number.isFinite(goldDiff) ? `${goldDiff > 0 ? "+" : ""}${goldDiff.toFixed(0)}` : "—",
      ].forEach((value, index) => {
        if (index === 2 || index === 4) {
          row.appendChild(createPlayerMatchupChampionCell(value));
          return;
        }
        const cell = document.createElement("td");
        cell.textContent = value;
        if (index === 5) cell.className = result === "승" ? "champion-rate-win" : "champion-rate-loss";
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
    table.append(head, body);
    content.appendChild(table);
  }
  $("player-matchup-modal").hidden = false;
  $("player-matchup-modal-close").focus();
}

function openPlayerChampionGames(playerName, championId, sourceRows, rowsByMatchPosition) {
  const games = sourceRows
    .filter((row) => playerNameKey(playerNameForRow(row)) === playerNameKey(playerName) && row.champion === championId)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))
      || String(b.id).localeCompare(String(a.id)));
  $("player-matchup-modal-title").textContent = `${playerName} · ${championDisplayName(championId)} 경기 기록`;
  const content = $("player-matchup-modal-content");
  content.replaceChildren();
  if (!games.length) {
    content.appendChild(createPlayerMatchupEmpty("선택한 챔피언의 경기 기록이 없습니다."));
  } else {
    const table = document.createElement("table");
    table.className = "player-matchup-table";
    const head = document.createElement("thead");
    const header = document.createElement("tr");
    ["날짜", playerName, "챔피언", "상대 선수", "챔피언", "선후픽", "GD@15", "승패"].forEach((label) => {
      const cell = document.createElement("th");
      cell.textContent = label;
      header.appendChild(cell);
    });
    head.appendChild(header);
    const body = document.createElement("tbody");
    games.forEach((rowData) => {
      const opponent = playerMatchupOpponentForRow(rowData, rowsByMatchPosition);
      const row = document.createElement("tr");
      const date = document.createElement("td");
      date.textContent = rowData.date || "날짜 없음";
      const player = document.createElement("td");
      player.textContent = playerName;
      const opponentPlayer = document.createElement("td");
      opponentPlayer.textContent = opponentPlayerNameForRow(rowData)
        || (opponent ? playerNameForRow(opponent) : "—");
      const role = playerMatchupPickRole(rowData);
      const roleCell = document.createElement("td");
      roleCell.textContent = role === "FIRST" ? "선픽" : role === "SECOND" ? "후픽" : "—";
      const goldDiff = rowData.gd15 === null || rowData.gd15 === undefined || rowData.gd15 === ""
        ? null
        : Number(rowData.gd15);
      const goldDiffCell = document.createElement("td");
      goldDiffCell.textContent = goldDiff !== null && Number.isFinite(goldDiff)
        ? `${goldDiff > 0 ? "+" : ""}${goldDiff.toFixed(0)}`
        : "—";
      const result = rowData.won ? "승" : "패";
      const resultCell = document.createElement("td");
      resultCell.textContent = result;
      resultCell.className = result === "승" ? "champion-rate-win" : "champion-rate-loss";
      row.append(
        date,
        player,
        createPlayerMatchupChampionCell(rowData.champion),
        opponentPlayer,
        createPlayerMatchupChampionCell(opponent?.champion || rowData.opponentChampion),
        roleCell,
        goldDiffCell,
        resultCell,
      );
      body.appendChild(row);
    });
    table.append(head, body);
    content.appendChild(table);
  }
  $("player-matchup-modal").hidden = false;
  $("player-matchup-modal-close").focus();
}

function closePlayerMatchupDetails() {
  $("player-matchup-modal").hidden = true;
}

function getAvailableChampionRateLeagues() {
  return analysisLeagueFiltersForMode().map(({ value }) => value);
}

function updateChampionRatePositionButtons(rows) {
  const search = $("champion-rate-search").value;
  const championIds = [...new Set(rows.map((row) => row.champion).filter(Boolean))];
  const exactChampion = championSearchTerms(search).length
    ? championIds.find((id) => championMatchesExactSearch(championById(id) || { id, name: id }, search))
    : "";
  const matchingChampions = championSearchTerms(search).length
    ? championIds.filter((id) => matchesChampionQuery(championById(id) || { id, name: id }, search))
    : [];
  const selectedChampion = exactChampion || (matchingChampions.length === 1 ? matchingChampions[0] : "");
  if (selectedChampion !== championRateSelectedChampionId) {
    championRateSelectedChampionId = selectedChampion;
    championRateSelectedLane = "";
  }
  const positions = selectedChampion
    ? [...new Set(rows
      .filter((row) => row.champion === selectedChampion)
      .map((row) => normalizeLane(row.position))
      .filter(Boolean))]
      .sort((a, b) => LANES.findIndex((lane) => lane.id === a) - LANES.findIndex((lane) => lane.id === b))
    : [];
  if (!positions.includes(championRateSelectedLane)) championRateSelectedLane = positions[0] || "";
  document.querySelectorAll("[data-champion-rate-position]").forEach((button) => {
    const position = button.dataset.championRatePosition;
    const available = positions.includes(position);
    const active = position === championRateSelectedLane;
    button.disabled = !available || positions.length < 2;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  return selectedChampion;
}

function championRateGameKey(row) {
  return `${row.sourceLeague || row.league || ""}|${row.id || ""}`;
}

function championRateTeamKey(team) {
  return String(team || "").trim().toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
}

function championRateRelationStats(rows, selectedChampion, selectedLane, relation) {
  const gamesById = new Map();
  rows.forEach((row) => {
    if (!row.id) return;
    const key = championRateGameKey(row);
    if (!gamesById.has(key)) gamesById.set(key, []);
    gamesById.get(key).push(row);
  });
  const targetRows = rows.filter((row) => row.champion === selectedChampion
    && normalizeLane(row.position) === selectedLane
    && (championRatePickFilter === "ALL" || row.pickRole === championRatePickFilter));
  const stats = new Map();
  targetRows.forEach((target) => {
    if (!target.side && !target.team) return;
    (gamesById.get(championRateGameKey(target)) || []).forEach((other) => {
      const position = normalizeLane(other.position);
      if (!other.champion || !position || position === selectedLane) return;
      const sameTeam = target.side && other.side
        ? target.side === other.side
        : target.team && other.team && championRateTeamKey(target.team) === championRateTeamKey(other.team);
      if (relation === "SYNERGY" ? sameTeam !== true : sameTeam !== false) return;
      const key = `${position}|${other.champion}`;
      if (!stats.has(key)) stats.set(key, { position, champion: other.champion, games: 0, wins: 0 });
      const result = stats.get(key);
      result.games += 1;
      result.wins += target.won ? 1 : 0;
    });
  });
  return [...stats.values()].sort((a, b) => (
    LANES.findIndex((lane) => lane.id === a.position) - LANES.findIndex((lane) => lane.id === b.position)
    || b.games - a.games
    || a.champion.localeCompare(b.champion, "en")
  ));
}

function renderChampionRateAnalysisPanel(mode, selectedChampion, selectedLane, rows) {
  const lane = LANES.find((entry) => entry.id === selectedLane);
  const champion = championById(selectedChampion);
  const targetRows = rows.filter((row) => row.champion === selectedChampion
    && normalizeLane(row.position) === selectedLane
    && (championRatePickFilter === "ALL" || row.pickRole === championRatePickFilter));
  const wins = targetRows.filter((row) => row.won).length;
  const games = targetRows.length;

  if (mode === "MATCHUP") {
    const panel = document.createElement("section");
    panel.className = "panel champion-rate-analysis-panel";
    const heading = document.createElement("h3");
    const subtitle = document.createElement("p");
    subtitle.className = "champion-rate-analysis-subtitle";
    heading.textContent = "매치업";
    subtitle.textContent = `${champion?.name || selectedChampion} · ${lane?.label || selectedLane} 포지션 기본 승률`;
    const summary = document.createElement("div");
    summary.className = "champion-rate-analysis-summary";
    [
      ["경기", `${games}회`],
      ["승", `${wins}승`],
      ["패", `${games - wins}패`],
      ["승률", games ? `${(wins / games * 100).toFixed(1)}%` : "—"],
    ].forEach(([label, value]) => {
      const stat = document.createElement("div");
      stat.className = "champion-rate-analysis-stat";
      const caption = document.createElement("span");
      caption.textContent = label;
      const result = document.createElement("strong");
      result.textContent = value;
      if (label === "승률" && games) {
        if (wins / games > 0.5) result.classList.add("champion-rate-win");
        else if (wins / games < 0.5) result.classList.add("champion-rate-loss");
      }
      stat.append(caption, result);
      summary.appendChild(stat);
    });
    panel.append(heading, subtitle, summary);
    return panel;
  }

  const relation = mode === "INDIRECT" ? "INDIRECT" : "SYNERGY";
  const panel = document.createElement("section");
  panel.className = "champion-rate-analysis-matrix-panel";
  const heading = document.createElement("h3");
  heading.className = "champion-rate-analysis-matrix-title";
  const subtitle = document.createElement("p");
  subtitle.className = "champion-rate-analysis-subtitle";
  heading.textContent = relation === "INDIRECT" ? "간접 매치업" : "아군 시너지";
  subtitle.textContent = relation === "INDIRECT"
    ? `${champion?.name || selectedChampion} · ${lane?.label || selectedLane} 기준 상대 다른 포지션 챔피언과의 승률 (선택 팀 기준)`
    : `${champion?.name || selectedChampion} · ${lane?.label || selectedLane} 기준 아군 다른 포지션 챔피언과의 승률 (선택 팀 기준)`;
  const relationRows = championRateRelationStats(rows, selectedChampion, selectedLane, relation);
  const board = document.createElement("div");
  board.className = "champion-rate-analysis-board";
  LANES.forEach((position) => {
    const positionPanel = document.createElement("section");
    positionPanel.className = "panel champion-rate-column";
    const positionHeading = document.createElement("h2");
    positionHeading.textContent = `${position.label} · ${position.id}`;
    const tableWrap = document.createElement("div");
    tableWrap.className = "champion-rate-table-wrap";
    const table = document.createElement("table");
    table.className = "champion-rate-table";
    const head = document.createElement("thead");
    const header = document.createElement("tr");
    ["챔피언", "승률", "픽", "승·패"].forEach((label) => {
      const cell = document.createElement("th");
      cell.textContent = label;
      header.appendChild(cell);
    });
    head.appendChild(header);
    const body = document.createElement("tbody");
    const positionRows = relationRows.filter((entry) => entry.position === position.id);
    if (position.id === selectedLane || !positionRows.length) {
      const row = document.createElement("tr");
      const message = document.createElement("td");
      message.colSpan = 4;
      message.className = "champion-rate-no-results";
      message.textContent = position.id === selectedLane
        ? "검색한 챔피언 포지션"
        : relation === "INDIRECT" ? "상대 포지션 기록 없음" : "아군 포지션 기록 없음";
      row.appendChild(message);
      body.appendChild(row);
    }
    positionRows.forEach((entry) => {
      if (position.id === selectedLane) return;
      const row = document.createElement("tr");
      const nameCell = document.createElement("td");
      nameCell.className = "champion-rate-name";
      const relationChampion = championById(entry.champion);
      const relationImageUrl = championImageUrl(relationChampion);
      if (relationImageUrl) {
        const image = document.createElement("img");
        image.src = relationImageUrl;
        image.alt = "";
        image.loading = "lazy";
        image.addEventListener("error", () => { image.hidden = true; });
        nameCell.appendChild(image);
      }
      const name = document.createElement("strong");
      name.className = "champion-rate-analysis-champion-name";
      name.textContent = relationChampion?.name || entry.champion;
      nameCell.appendChild(name);
      const rate = document.createElement("td");
      rate.className = entry.wins / entry.games >= 0.5 ? "champion-rate-win" : "champion-rate-loss";
      rate.textContent = `${(entry.wins / entry.games * 100).toFixed(1)}%`;
      const picks = document.createElement("td");
      picks.textContent = String(entry.games);
      const record = document.createElement("td");
      record.textContent = `${entry.wins}승 ${entry.games - entry.wins}패`;
      row.append(nameCell, rate, picks, record);
      body.appendChild(row);
    });
    table.append(head, body);
    tableWrap.appendChild(table);
    positionPanel.append(positionHeading, tableWrap);
    board.appendChild(positionPanel);
  });
  panel.append(heading, subtitle, board);
  return panel;
}

function renderChampionRateAnalysis(rows, selectedChampion) {
  const analysis = $("champion-rate-analysis");
  const board = $("champion-rate-board");
  const multiMatchup = $("champion-rate-multi-matchup");
  analysis.replaceChildren();
  multiMatchup.hidden = championRateActiveMode !== "MULTI";
  if (championRateActiveMode === "MULTI") {
    analysis.hidden = true;
    board.hidden = true;
    championRateMultiMatchupRows = rows;
    renderChampionRateMultiMatchup(rows);
    return;
  }
  analysis.classList.toggle("champion-rate-analysis-matrix", championRateActiveMode !== "MATCHUP");
  if (!selectedChampion || !championRateSelectedLane) {
    analysis.hidden = true;
    board.hidden = false;
    return;
  }
  analysis.appendChild(renderChampionRateAnalysisPanel(
    championRateActiveMode,
    selectedChampion,
    championRateSelectedLane,
    rows,
  ));
  analysis.hidden = false;
  board.hidden = championRateActiveMode !== "MATCHUP";
}

function championRateMultiSelections(team) {
  return LANES
    .map(({ id }) => ({ position: id, champion: championRateMultiMatchupSelections[team][id] }))
    .filter(({ champion }) => champion);
}

function championRateSameChampion(left, right) {
  const leftId = championById(left)?.id || left;
  const rightId = championById(right)?.id || right;
  return normalizeChampionId(leftId) === normalizeChampionId(rightId);
}

function renderChampionRateMultiSlots() {
  const container = $("champion-rate-multi-slots");
  container.replaceChildren();
  ["A", "B"].forEach((team) => {
    const teamPanel = document.createElement("section");
    teamPanel.className = `champion-rate-multi-team champion-rate-multi-team-${team.toLowerCase()}`;
    const heading = document.createElement("h3");
    heading.textContent = `${team}팀`;
    teamPanel.appendChild(heading);
    LANES.forEach((lane) => {
      const row = document.createElement("div");
      row.className = "champion-rate-multi-slot";
      const label = document.createElement("label");
      label.textContent = lane.label;
      const input = document.createElement("input");
      input.type = "search";
      input.autocomplete = "off";
      input.dataset.multiMatchupTeam = team;
      input.dataset.multiMatchupPosition = lane.id;
      input.id = `champion-rate-multi-${team.toLowerCase()}-${lane.id.toLowerCase()}`;
      input.setAttribute("aria-label", `${team}팀 ${lane.label} 챔피언`);
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", "false");
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-controls", `${input.id}-suggestions`);
      label.htmlFor = input.id;
      input.value = championRateMultiMatchupSelections[team][lane.id]
        ? championDisplayName(championRateMultiMatchupSelections[team][lane.id])
        : "";
      const suggestions = document.createElement("div");
      suggestions.id = `${input.id}-suggestions`;
      suggestions.className = "champion-rate-multi-suggestions";
      suggestions.setAttribute("role", "listbox");
      suggestions.hidden = true;
      const inputWrap = document.createElement("div");
      inputWrap.className = "champion-rate-multi-input-wrap";
      inputWrap.append(input, suggestions);
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "champion-rate-multi-clear";
      clear.dataset.multiMatchupClear = "true";
      clear.dataset.multiMatchupTeam = team;
      clear.dataset.multiMatchupPosition = lane.id;
      clear.setAttribute("aria-label", `${team}팀 ${lane.label} 챔피언 지우기`);
      clear.textContent = "×";
      clear.disabled = !championRateMultiMatchupSelections[team][lane.id];
      row.append(label, inputWrap, clear);
      teamPanel.appendChild(row);
    });
    container.appendChild(teamPanel);
  });
}

function renderChampionRateMultiSuggestions(input) {
  const suggestions = input.parentElement.querySelector(".champion-rate-multi-suggestions");
  const team = input.dataset.multiMatchupTeam;
  const position = input.dataset.multiMatchupPosition;
  const selectedElsewhere = Object.entries(championRateMultiMatchupSelections)
    .flatMap(([selectedTeam, slots]) => Object.entries(slots)
      .filter(([selectedPosition]) => selectedTeam !== team || selectedPosition !== position)
      .map(([, champion]) => champion))
    .filter(Boolean);
  const matches = championList
    .filter((champion) => matchesChampionQuery(champion, input.value))
    .filter((champion) => !selectedElsewhere.some((selected) => championRateSameChampion(selected, champion.id)))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"))
    .slice(0, 30);
  suggestions.replaceChildren();
  matches.forEach((champion) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "champion-rate-multi-suggestion";
    option.dataset.multiMatchupChampion = champion.id;
    option.setAttribute("role", "option");
    option.textContent = champion.name;
    suggestions.appendChild(option);
  });
  if (!matches.length) {
    const empty = document.createElement("span");
    empty.className = "champion-rate-multi-suggestions-empty";
    empty.textContent = "검색 결과가 없습니다.";
    suggestions.appendChild(empty);
  }
  suggestions.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function championRateMultiTeamRows(rows, selections, applyPickFilter = false) {
  const selectedRows = selections.map(({ position, champion }) => rows.find((row) => (
    normalizeLane(row.position) === position && championRateSameChampion(row.champion, champion)
  )));
  if (selectedRows.some((row) => !row)) return null;
  if (applyPickFilter && championRatePickFilter !== "ALL"
    && selectedRows.some((row) => row.pickRole !== championRatePickFilter)) return null;
  return selectedRows;
}

function renderChampionRateMultiMatchupResults(rows) {
  const aSelections = championRateMultiSelections("A");
  const bSelections = championRateMultiSelections("B");
  const summary = $("champion-rate-multi-summary");
  const body = $("champion-rate-multi-rows");
  const matches = [];
  if (aSelections.length) {
    const games = new Map();
    rows.forEach((row) => {
      if (!row.id || !["BLUE", "RED"].includes(String(row.side || "").toUpperCase())) return;
      const key = championRateGameKey(row);
      if (!games.has(key)) games.set(key, { BLUE: [], RED: [] });
      games.get(key)[String(row.side).toUpperCase()].push(row);
    });
    games.forEach((sides) => {
      const addMatch = (aSide, bSide) => {
        const aRows = championRateMultiTeamRows(sides[aSide], aSelections, true);
        if (!aRows) return;
        const bRows = bSelections.length ? championRateMultiTeamRows(sides[bSide], bSelections) : [];
        if (bSelections.length && !bRows) return;
        const aTeam = aRows.find((row) => row.team)?.team || sides[aSide][0]?.team || "—";
        const bTeam = (bRows.length ? bRows : sides[bSide]).find((row) => row.team)?.team || "—";
        matches.push({
          date: aRows[0]?.date || sides[aSide][0]?.date || "",
          league: aRows[0]?.league || sides[aSide][0]?.league || "—",
          tournamentDetails: internationalTournamentDetails(aRows[0] || sides[aSide][0]),
          aSide,
          bSide,
          aTeam,
          bTeam,
          won: Boolean(aRows[0]?.won),
        });
      };
      addMatch("BLUE", "RED");
      addMatch("RED", "BLUE");
    });
  }
  matches.sort((a, b) => b.date.localeCompare(a.date));
  const wins = matches.filter((match) => match.won).length;
  const losses = matches.length - wins;
  const summaryValues = [
    ["판수", matches.length],
    ["승", wins],
    ["패", losses],
    ["승률", matches.length ? `${(wins / matches.length * 100).toFixed(1)}%` : "-"],
  ];
  summary.replaceChildren();
  summaryValues.forEach(([label, value]) => {
    const stat = document.createElement("div");
    stat.className = "champion-rate-multi-stat";
    const title = document.createElement("span");
    title.textContent = label;
    const result = document.createElement("strong");
    result.textContent = String(value);
    if (label === "승률" && matches.length) {
      result.classList.add(wins / matches.length >= 0.5 ? "champion-rate-win" : "champion-rate-loss");
    }
    stat.append(title, result);
    summary.appendChild(stat);
  });
  body.replaceChildren();
  if (!aSelections.length) {
    const row = document.createElement("tr");
    const message = document.createElement("td");
    message.colSpan = 7;
    message.className = "champion-rate-no-results";
    message.textContent = "A팀 조합에 최소 1명 이상의 챔피언을 입력해 주세요.";
    row.appendChild(message);
    body.appendChild(row);
    return;
  }
  if (!matches.length) {
    const row = document.createElement("tr");
    const message = document.createElement("td");
    message.colSpan = 7;
    message.className = "champion-rate-no-results";
    message.textContent = "조건에 일치하는 경기가 없습니다.";
    row.appendChild(message);
    body.appendChild(row);
    return;
  }
  const aCombination = aSelections.map(({ champion }) => championDisplayName(champion)).join("+");
  const bCombination = bSelections.length
    ? bSelections.map(({ champion }) => championDisplayName(champion)).join("+")
    : "-";
  matches.forEach((match) => {
    const row = document.createElement("tr");
    const dateCell = document.createElement("td");
    dateCell.textContent = match.date || "날짜 없음";
    row.appendChild(dateCell);
    const tournamentCell = document.createElement("td");
    const tournamentName = document.createElement("span");
    tournamentName.textContent = match.tournamentDetails?.displayName || analysisLeagueLabel(match.league);
    tournamentCell.appendChild(tournamentName);
    if (match.tournamentDetails?.stage) {
      const stageBadge = document.createElement("span");
      stageBadge.className = "international-stage-badge";
      stageBadge.textContent = match.tournamentDetails.stage;
      tournamentCell.append(" ", stageBadge);
    }
    row.appendChild(tournamentCell);
    const appendTeam = (name, side) => {
      const cell = document.createElement("td");
      const team = document.createElement("span");
      team.className = "champion-rate-multi-team-name";
      team.textContent = name;
      const badge = document.createElement("span");
      badge.className = `champion-rate-side-badge ${side === "BLUE" ? "blue" : "red"}`;
      badge.textContent = side === "BLUE" ? "B" : "R";
      cell.append(team, badge);
      row.appendChild(cell);
    };
    const appendCombination = (value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    };
    appendTeam(match.aTeam, match.aSide);
    appendCombination(aCombination);
    appendTeam(match.bTeam, match.bSide);
    appendCombination(bCombination);
    const result = document.createElement("td");
    result.className = match.won ? "champion-rate-win" : "champion-rate-loss";
    result.textContent = match.won ? "승리" : "패배";
    row.appendChild(result);
    body.appendChild(row);
  });
}

function renderChampionRateMultiMatchup(rows) {
  renderChampionRateMultiSlots();
  renderChampionRateMultiMatchupResults(rows);
}

function renderChampionRates() {
  const board = $("champion-rate-board");
  const total = $("champion-rate-total");
  const sourceRows = getChampionRateSourceRows(championRateActiveMode === "MULTI");
  const availableLeagues = getAvailableChampionRateLeagues();
  if (!championRateLeagues) championRateLeagues = new Set(ANALYSIS_LEAGUE_FILTERS.map(({ value }) => value));
  const leagueFilters = $("champion-rate-leagues");
  leagueFilters.replaceChildren();
  [
    { value: "ALL", label: "전체" },
    ...availableLeagues.map((league) => ({
      value: league,
      label: analysisLeagueLabel(league),
    })),
  ].forEach(({ value, label }) => {
    const button = document.createElement("button");
    const active = value === "ALL"
      ? availableLeagues.every((league) => championRateLeagues.has(league))
      : championRateLeagues.has(value);
    button.type = "button";
    button.className = `champion-rate-league-button${active ? " active" : ""}`;
    button.dataset.championRateLeague = value;
    button.setAttribute("aria-pressed", String(active));
    button.textContent = label;
    leagueFilters.appendChild(button);
  });
  const patches = getAnalysisPatchPool();
  syncAnalysisPatchSelection(patches);
  const recentPatchList = $("champion-rate-patch-list");
  const otherPatchList = $("champion-rate-other-patch-list");
  const otherPatchesButton = $("champion-rate-other-patches");
  const recentPatches = patches.slice(0, 5);
  const otherPatches = patches.slice(5);
  recentPatchList.replaceChildren(createPatchOption("ALL", "전체", patches.every((patch) => selectedAnalysisPatches.has(patch)), (checked) => {
    setAnalysisPatchSelection(checked ? patches : []);
  }));
  recentPatches.forEach((patch) => {
    recentPatchList.appendChild(createPatchOption(patch, patch, selectedAnalysisPatches.has(patch), (checked) => {
      toggleAnalysisPatch(patch, checked);
    }));
  });
  if (recentPatches.length) {
    const trailingGroup = document.createElement("span");
    trailingGroup.className = "champion-rate-patch-trailing";
    trailingGroup.append(recentPatchList.lastElementChild, otherPatchesButton);
    recentPatchList.appendChild(trailingGroup);
  } else {
    recentPatchList.appendChild(otherPatchesButton);
  }
  recentPatchList.appendChild(createLatestPatchesButton());
  otherPatchList.replaceChildren(...otherPatches.map((patch) => createPatchOption(patch, patch, selectedAnalysisPatches.has(patch), (checked) => {
    toggleAnalysisPatch(patch, checked);
  })));
  otherPatchesButton.hidden = otherPatches.length === 0;
  otherPatchesButton.textContent = championRateOtherPatchesOpen ? "그 외 패치 접기" : `그 외 패치 (${otherPatches.length})`;
  otherPatchesButton.setAttribute("aria-expanded", String(championRateOtherPatchesOpen));
  otherPatchList.hidden = !championRateOtherPatchesOpen;

  const allPatchesSelected = patches.every((patch) => selectedAnalysisPatches.has(patch));
  const filtered = sourceRows.filter((row) => championRateLeagues.has(row.league)
    && (allPatchesSelected || selectedAnalysisPatches.has(PatchVersionUtils.normalizePatchVersion(row.patch)))
    && ($("champion-rate-game-filter").value !== "1" || isMatchOpeningGame(row.game ?? row.gameNumber)));
  const selectedChampion = updateChampionRatePositionButtons(filtered);
  renderChampionRateAnalysis(filtered, selectedChampion);
  $("champion-rates-view").classList.toggle("multi-matchup-active", championRateActiveMode === "MULTI");
  const gameCount = new Set(filtered.map(championRateGameKey)).size;
  total.textContent = `${gameCount.toLocaleString("ko-KR")}경기 · ${filtered.length.toLocaleString("ko-KR")} 포지션 기록`;
  document.querySelectorAll("[data-champion-rate-pick]").forEach((button) => {
    const active = button.dataset.championRatePick === championRatePickFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-champion-rate-mode]").forEach((button) => {
    const active = button.dataset.championRateMode === championRateActiveMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  board.replaceChildren();

  if (!sourceRows.length && championRateActiveMode !== "MULTI") {
    const empty = document.createElement("section");
    empty.className = "panel empty-state champion-rate-empty";
    const icon = document.createElement("span");
    icon.className = "empty-state-icon";
    icon.textContent = "⌁";
    const heading = document.createElement("strong");
    heading.textContent = "OE 선수별 데이터를 찾을 수 없습니다.";
    const message = document.createElement("span");
    message.textContent = "scripts/import-lckc-csv.ps1로 OE 선수 기록 파일을 생성해 주세요.";
    empty.append(icon, heading, message);
    board.appendChild(empty);
    return;
  }
  if (championRateActiveMode === "MULTI") return;

  const search = $("champion-rate-search").value;
  const hasSearch = championSearchTerms(search).length > 0;
  const aggregates = new Map(LANES.map((lane) => [lane.id, new Map()]));
  const laneForPosition = { top: "TOP", jng: "JUNGLE", jungle: "JUNGLE", mid: "MID", bot: "ADC", adc: "ADC", sup: "SUPPORT", support: "SUPPORT" };
  filtered.forEach((row) => {
    const lane = laneForPosition[String(row.position || "").toLowerCase()];
    if (!lane || !row.champion) return;
    const laneStats = aggregates.get(lane);
    if (!laneStats.has(row.champion)) {
      laneStats.set(row.champion, {
        champion: row.champion,
        games: 0,
        wins: 0,
        playerStatsGames: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        firstPickGames: 0,
        firstPickWins: 0,
        secondPickGames: 0,
        secondPickWins: 0,
        dpm: 0,
        gpm: 0,
        gd15: 0,
        csd15: 0,
        xpd15: 0,
        matchups: new Map(),
      });
    }
    const stats = laneStats.get(row.champion);
    stats.games += 1;
    stats.wins += row.won ? 1 : 0;
    stats.playerStatsGames += row.hasPlayerStats === false ? 0 : 1;
    if (row.pickRole === "FIRST") {
      stats.firstPickGames += 1;
      stats.firstPickWins += row.won ? 1 : 0;
    } else if (row.pickRole === "SECOND") {
      stats.secondPickGames += 1;
      stats.secondPickWins += row.won ? 1 : 0;
    }
    ["kills", "deaths", "assists", "dpm", "gpm", "gd15", "csd15", "xpd15"].forEach((key) => {
      stats[key] += Number(row[key]) || 0;
    });
    if (row.opponentChampion) {
      if (!stats.matchups.has(row.opponentChampion)) {
        stats.matchups.set(row.opponentChampion, {
          games: 0,
          wins: 0,
          firstPickGames: 0,
          firstPickWins: 0,
          secondPickGames: 0,
          secondPickWins: 0,
        });
      }
      const matchup = stats.matchups.get(row.opponentChampion);
      matchup.games += 1;
      matchup.wins += row.won ? 1 : 0;
      if (row.pickRole === "FIRST") {
        matchup.firstPickGames += 1;
        matchup.firstPickWins += row.won ? 1 : 0;
      } else if (row.pickRole === "SECOND") {
        matchup.secondPickGames += 1;
        matchup.secondPickWins += row.won ? 1 : 0;
      }
    }
  });

  LANES.forEach((lane) => {
    const panel = document.createElement("section");
    panel.className = "panel champion-rate-column";
    const heading = document.createElement("h2");
    heading.textContent = `${lane.label} · ${lane.id}`;
    panel.appendChild(heading);
    const tableWrap = document.createElement("div");
    tableWrap.className = "champion-rate-table-wrap";
    const table = document.createElement("table");
    table.className = "champion-rate-table";
    const thead = document.createElement("thead");
    const header = document.createElement("tr");
    const selectedRoleLabel = championRatePickFilter === "ALL" ? "" : championRatePickFilter === "FIRST" ? "선픽 " : "후픽 ";
    [ "챔피언", `${selectedRoleLabel}승률`, `${selectedRoleLabel}픽`, `${selectedRoleLabel}승·패` ].forEach((label) => {
      const cell = document.createElement("th");
      cell.textContent = label;
      header.appendChild(cell);
    });
    thead.appendChild(header);
    const tbody = document.createElement("tbody");
    const rows = [...aggregates.get(lane.id).values()]
      .filter((stats) => {
        const roleGames = championRatePickFilter === "ALL"
          ? stats.games
          : championRatePickFilter === "FIRST" ? stats.firstPickGames : stats.secondPickGames;
        if (!roleGames) return false;
        if (!hasSearch) return true;
        const champion = championById(stats.champion) || { id: stats.champion, name: stats.champion };
        return matchesChampionQuery(champion, search);
      })
      .sort((a, b) => {
        const aGames = championRatePickFilter === "ALL" ? a.games : championRatePickFilter === "FIRST" ? a.firstPickGames : a.secondPickGames;
        const bGames = championRatePickFilter === "ALL" ? b.games : championRatePickFilter === "FIRST" ? b.firstPickGames : b.secondPickGames;
        return bGames - aGames || a.champion.localeCompare(b.champion, "en");
      });

    rows.forEach((stats) => {
      const row = document.createElement("tr");
      const nameCell = document.createElement("td");
      nameCell.className = "champion-rate-name";
      const champion = championById(stats.champion);
      const imageUrl = championImageUrl(champion);
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = "";
        image.loading = "lazy";
        image.addEventListener("error", () => { image.hidden = true; });
        nameCell.appendChild(image);
      }
      const detailButton = document.createElement("button");
      detailButton.type = "button";
      detailButton.className = "champion-rate-detail-button";
      detailButton.textContent = champion?.name || stats.champion;
      detailButton.addEventListener("click", () => openChampionRateDetails(lane.id, stats));
      nameCell.appendChild(detailButton);
      const selectedGames = championRatePickFilter === "ALL" ? stats.games : championRatePickFilter === "FIRST" ? stats.firstPickGames : stats.secondPickGames;
      const selectedWins = championRatePickFilter === "ALL" ? stats.wins : championRatePickFilter === "FIRST" ? stats.firstPickWins : stats.secondPickWins;
      const selectedLosses = selectedGames - selectedWins;
      const winRate = document.createElement("td");
      winRate.className = selectedGames && selectedWins / selectedGames >= 0.5 ? "champion-rate-win" : "champion-rate-loss";
      winRate.textContent = selectedGames ? `${(selectedWins / selectedGames * 100).toFixed(1)}%` : "—";
      const picks = document.createElement("td");
      picks.textContent = String(selectedGames);
      const record = document.createElement("td");
      record.textContent = `${selectedWins}승 ${selectedLosses}패`;
      row.append(nameCell, winRate, picks, record);
      tbody.appendChild(row);
    });
    if (!rows.length) {
      const row = document.createElement("tr");
      const message = document.createElement("td");
      message.colSpan = 4;
      message.className = "champion-rate-no-results";
      message.textContent = searchTerms.length ? "검색 결과가 없습니다." : "이 포지션의 데이터가 없습니다.";
      row.appendChild(message);
      tbody.appendChild(row);
    }
    table.append(thead, tbody);
    tableWrap.appendChild(table);
    panel.appendChild(tableWrap);
    board.appendChild(panel);
  });
}

function openChampionRateDetails(lane, stats) {
  championRateMatchupPickFilter = "ALL";
  const champion = championById(stats.champion);
  const title = `${champion?.name || stats.champion} · ${LANES.find((item) => item.id === lane)?.label || lane}`;
  $("champion-rate-modal-title").textContent = title;
  const content = $("champion-rate-modal-content");
  content.replaceChildren();
  const summary = document.createElement("div");
  summary.className = "champion-rate-detail-summary";
  const winRate = `${(stats.wins / stats.games * 100).toFixed(1)}%`;
  const average = (key, digits = 1) => stats.playerStatsGames
    ? (stats[key] / stats.playerStatsGames).toFixed(digits)
    : "기록 없음";
  [
    ["픽", stats.games],
    ["승률", winRate],
    ["선픽 승률", stats.firstPickGames ? `${(stats.firstPickWins / stats.firstPickGames * 100).toFixed(1)}% (${stats.firstPickGames}픽)` : "기록 없음"],
    ["후픽 승률", stats.secondPickGames ? `${(stats.secondPickWins / stats.secondPickGames * 100).toFixed(1)}% (${stats.secondPickGames}픽)` : "기록 없음"],
    ["KDA", stats.playerStatsGames ? `${average("kills")} / ${average("deaths")} / ${average("assists")}` : "기록 없음"],
    ["DPM", average("dpm", 0)],
    ["GPM", average("gpm", 0)],
    ["GD@15", average("gd15", 0)],
    ["CSD@15", average("csd15")],
    ["XPD@15", average("xpd15", 0)],
  ].forEach(([label, value]) => {
    const item = document.createElement("div");
    item.className = "champion-rate-detail-stat";
    const key = document.createElement("span");
    key.textContent = label;
    const number = document.createElement("strong");
    number.textContent = String(value);
    item.append(key, number);
    summary.appendChild(item);
  });
  content.appendChild(summary);

  const matchupHeading = document.createElement("div");
  matchupHeading.className = "champion-rate-matchup-heading-row";
  const heading = document.createElement("h3");
  heading.className = "champion-rate-matchup-heading";
  heading.textContent = "동일 포지션 상대 챔피언 맞대결";
  const matchupFilter = document.createElement("div");
  matchupFilter.className = "champion-rate-matchup-filter";
  matchupFilter.setAttribute("role", "group");
  matchupFilter.setAttribute("aria-label", "맞대결 픽 역할 선택");
  const matchupCards = document.createElement("div");
  matchupCards.className = "champion-rate-matchup-cards";
  const renderMatchups = () => {
    matchupFilter.replaceChildren();
    [
      { value: "ALL", label: "모두" },
      { value: "FIRST", label: "선픽" },
      { value: "SECOND", label: "후픽" },
    ].forEach(({ value, label }) => {
      const button = document.createElement("button");
      const active = value === championRateMatchupPickFilter;
      button.type = "button";
      button.className = `champion-rate-pick-button${active ? " active" : ""}`;
      button.dataset.matchupPick = value;
      button.setAttribute("aria-pressed", String(active));
      button.textContent = label;
      button.addEventListener("click", () => {
        championRateMatchupPickFilter = value;
        renderMatchups();
      });
      matchupFilter.appendChild(button);
    });

    matchupCards.replaceChildren();
    const matchups = [...stats.matchups.entries()]
      .map(([opponent, result]) => {
        const games = championRateMatchupPickFilter === "ALL" ? result.games
          : championRateMatchupPickFilter === "FIRST" ? result.firstPickGames : result.secondPickGames;
        const wins = championRateMatchupPickFilter === "ALL" ? result.wins
          : championRateMatchupPickFilter === "FIRST" ? result.firstPickWins : result.secondPickWins;
        return { opponent, games, wins };
      })
      .filter((result) => result.games > 0)
      .sort((a, b) => b.games - a.games || a.opponent.localeCompare(b.opponent, "en"));
    matchups.forEach(({ opponent, games, wins }) => {
      const card = document.createElement("article");
      card.className = "champion-rate-matchup-card";
      const opponentChampion = championById(opponent);
      const imageUrl = championImageUrl(opponentChampion);
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = "";
        image.loading = "lazy";
        image.addEventListener("error", () => { image.hidden = true; });
        card.appendChild(image);
      }
      const name = document.createElement("strong");
      name.textContent = opponentChampion?.name || opponent;
      const record = document.createElement("span");
      record.textContent = `${games}경기 · ${wins}승 ${games - wins}패`;
      const rate = document.createElement("b");
      rate.className = wins / games >= 0.5 ? "champion-rate-win" : "champion-rate-loss";
      rate.textContent = `${(wins / games * 100).toFixed(1)}%`;
      card.append(name, record, rate);
      matchupCards.appendChild(card);
    });
    if (!matchups.length) {
      const empty = document.createElement("p");
      empty.className = "champion-rate-matchup-empty";
      empty.textContent = "선택한 픽 역할의 맞대결 데이터가 없습니다.";
      matchupCards.appendChild(empty);
    }
  };
  matchupHeading.append(heading, matchupFilter);
  content.append(matchupHeading, matchupCards);
  renderMatchups();
  $("champion-rate-modal").hidden = false;
  $("champion-rate-modal-close").focus();
}

function closeChampionRateDetails() {
  $("champion-rate-modal").hidden = true;
}

function addCount(map, key) {
  map.set(key, (map.get(key) || 0) + 1);
}

function laneLabel(entry) {
  return (LANES.find((candidate) => candidate.id === entry.lane) || getPreferredLane(entry.id)).label;
}

function teamSide(record, team) {
  const focusSide = team === record.ourTeam ? "OUR" : team === record.opponentTeam ? "OPPONENT" : null;
  if (!focusSide) return null;
  const blueSide = record.blueSide || (record.blueTeam === "상대 팀" || record.blueTeam === "OPPONENT" ? "OPPONENT" : record.blueTeam === "우리 팀" || record.blueTeam === "OUR" || record.blueTeam === record.ourTeam ? "OUR" : "OPPONENT");
  return focusSide === blueSide ? "BLUE" : "RED";
}

function teamPickRole(record, team) {
  const side = teamSide(record, team);
  if (!side) return null;
  if (!record.blueSide && !record.blueTeamName) {
    return team === record.ourTeam ? record.firstPick || "선픽" : record.firstPick === "선픽" ? "후픽" : "선픽";
  }
  const blueFirst = bluePickRole(record) === "선픽";
  return (side === "BLUE") === blueFirst ? "선픽" : "후픽";
}

function outcomeForTeam(record, team) {
  if (record.result !== "승" && record.result !== "패") return null;
  return team === record.ourTeam ? record.result : record.result === "승" ? "패" : "승";
}

function makeBarPanel(eyebrow, title, values) {
  const panel = document.createElement("section");
  panel.className = "panel chart-panel";
  const eyebrowNode = document.createElement("div");
  eyebrowNode.className = "eyebrow";
  eyebrowNode.textContent = eyebrow;
  const titleNode = document.createElement("h2");
  titleNode.textContent = title;
  const chart = document.createElement("div");
  chart.className = "bar-chart";
  const sorted = [...values.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  const maximum = sorted[0]?.[1] || 1;
  if (!sorted.length) {
    const blank = document.createElement("div");
    blank.className = "empty-pool";
    blank.textContent = "이 데이터가 아직 없습니다.";
    chart.appendChild(blank);
  }
  sorted.forEach(([label, count]) => {
    const row = document.createElement("div");
    row.className = "bar-row";
    const name = document.createElement("span");
    name.className = "bar-label";
    name.textContent = label;
    const track = document.createElement("span");
    track.className = "bar-track";
    const fill = document.createElement("span");
    fill.className = "bar-fill";
    fill.style.width = `${count / maximum * 100}%`;
    track.appendChild(fill);
    const number = document.createElement("span");
    number.className = "bar-value";
    number.textContent = String(count);
    row.append(name, track, number);
    chart.appendChild(row);
  });
  panel.append(eyebrowNode, titleNode, chart);
  return panel;
}

function exportRecords() {
  const data = JSON.stringify(state.records, null, 2);
  const blob = new Blob([data], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `scrimlab-records-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function normalizeLane(value) {
  return window.PlayerMatchup.normalizePosition(value);
}

function gridPlayerLaneMap(team) {
  const players = Array.isArray(team?.players) ? team.players : [];
  const supportItems = new Set(["bloodsong", "dream maker", "celestial opposition", "solstice sleigh", "zaz'zak's realmspike"]);
  const lanes = new Map();
  players.forEach((player) => {
    const roles = Array.isArray(player.roles) ? player.roles : player.roles ? [player.roles] : [];
    const explicitLane = roles.map((role) => normalizeLane(
      typeof role === "object" ? role?.name || role?.lane || role?.role : role
    )).find(Boolean);
    if (explicitLane) {
      lanes.set(player, explicitLane);
      return;
    }

    const itemNames = (Array.isArray(player.inventory?.items) ? player.inventory.items : [])
      .map((item) => String(item?.name || "").trim().toLowerCase());
    const questLanes = new Set();
    if (itemNames.includes("top lane quest reward")) questLanes.add("TOP");
    const neutralMinions = (Array.isArray(player.unitKills) ? player.unitKills : [])
      .filter((entry) => String(entry?.unitName || "").toLowerCase() === "neutralminion")
      .reduce((total, entry) => total + (Number(entry.count) || 0), 0);
    if (itemNames.includes("jungle quest reward") || neutralMinions >= 50) questLanes.add("JUNGLE");
    if (itemNames.includes("mid lane quest reward")) questLanes.add("MID");
    if (itemNames.some((name) => supportItems.has(name))) questLanes.add("SUPPORT");
    if (questLanes.size === 1) lanes.set(player, [...questLanes][0]);
  });

  const usedLanes = new Set(lanes.values());
  const unassignedPlayers = players.filter((player) => !lanes.has(player));
  if (unassignedPlayers.length === 1 && !usedLanes.has("ADC")) lanes.set(unassignedPlayers[0], "ADC");
  return lanes;
}

function resolveGridChampion(value) {
  const text = typeof value === "object" ? (value.name || value.id || value.champion || value.championName || "") : String(value || "");
  const normalized = text.trim().toLowerCase();
  const canonical = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!normalized) return null;
  return championList.find((champion) =>
    canonical(champion.id) === canonical(normalized)
    || canonical(champion.name) === canonical(normalized)
    || CHAMPION_ID_ALIASES[normalized] === champion.id.toLowerCase()
  ) || null;
}

function parseGridRows(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const json = JSON.parse(trimmed);
    if (Array.isArray(json)) return json;
    if (json && typeof json === "object") return [json];
  } catch (_) {
    // JSONL is parsed line by line below.
  }
  return trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).flatMap((line) => {
    try {
      const row = JSON.parse(line);
      return row && typeof row === "object" ? [row] : [];
    } catch (_) {
      return [];
    }
  });
}

function championText(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") return value.name || value.id || value.champion || value.championName || "";
  return "";
}

function normalizedTeamName(value) {
  const team = teamDirectoryEntry(value);
  return rawTeamNameKey(team?.code || value);
}

function prepareGridGameImport(game, fallbackGameNumber, knownOpponentName, seriesPatch) {
  const gameNumber = Number.isInteger(Number(game.sequenceNumber)) && Number(game.sequenceNumber) > 0
    ? Number(game.sequenceNumber)
    : fallbackGameNumber;
  const gameTeams = Array.isArray(game.teams) ? game.teams : [];
  const teamForDrafter = (drafterId) => gameTeams.find((team) => String(team.id) === String(drafterId));
  const sideFor = (action) => {
    const side = String(teamForDrafter(action.drafter?.id)?.side || "").toLowerCase();
    return side === "red" || side === "blue" ? side.toUpperCase() : "";
  };
  const sequenceOneAction = game.draftActions.find((action) => Number(action.sequenceNumber) === 1);
  const firstPickSide = sequenceOneAction ? sideFor(sequenceOneAction) : "";
  const firstPick = firstPickSide ? firstPickSide === "BLUE" ? "선픽" : "후픽" : "미정";
  const firstSide = firstPick === "후픽" ? "RED" : "BLUE";
  const secondSide = firstSide === "BLUE" ? "RED" : "BLUE";
  const order = DRAFT_SEQUENCE.map(({ kind, team }) => ({
    kind,
    team: team === "FIRST" ? firstSide : secondSide,
  }));
  const playerLanes = new Map(gameTeams.map((team) => [team, gridPlayerLaneMap(team)]));
  const actions = Array(20).fill(null);
  const stages = [
    { kind: "BAN", indices: [0, 1, 2, 3, 4, 5] },
    { kind: "PICK", indices: [6, 7, 8, 9, 10, 11] },
    { kind: "BAN", indices: [12, 13, 14, 15] },
    { kind: "PICK", indices: [16, 17, 18, 19] },
  ];
  const importedCounts = { total: 0, bans: 0, picks: 0, positions: 0, invalidSides: 0 };
  const missingChampions = [];
  const assignedLanes = { BLUE: new Set(), RED: new Set() };
  let stageIndex = 0;
  let sawPick = false;
  let sawLateBan = false;
  const sortedActions = [...game.draftActions]
    .sort((a, b) => Number(a.sequenceNumber) - Number(b.sequenceNumber));

  sortedActions.forEach((sourceAction) => {
    const kind = String(sourceAction.type || "").toUpperCase();
    if (kind !== "PICK" && kind !== "BAN") return;
    if (kind === "PICK") {
      if (sawLateBan) stageIndex = 3;
      else {
        sawPick = true;
        stageIndex = 1;
      }
    } else if (sawPick) {
      sawLateBan = true;
      stageIndex = 2;
    }

    const side = sideFor(sourceAction);
    if (!side) {
      importedCounts.invalidSides += 1;
      return;
    }
    const team = teamForDrafter(sourceAction.drafter?.id);
    const draftableName = sourceAction.draftable?.name || sourceAction.draftable?.id;
    const draftableChampion = resolveGridChampion(draftableName);
    const draftableId = sourceAction.draftable?.id;
    const player = kind === "PICK"
      ? team?.players?.find((entry) => {
        const character = entry.character || {};
        const characterChampion = resolveGridChampion(character.name);
        return (draftableChampion && characterChampion?.id === draftableChampion.id)
          || (draftableId && String(character.id) === String(draftableId))
          || (draftableName && normalizedTeamName(character.name) === normalizedTeamName(draftableName));
      })
      : null;
    const champion = resolveGridChampion(player?.character?.name || draftableName);
    if (!champion) {
      if (draftableName || kind === "PICK") missingChampions.push(draftableName || `GAME ${gameNumber} ${side} 픽`);
      return;
    }

    const stage = stages[stageIndex];
    const slotIndex = stage.indices.find((index) =>
      !actions[index] && order[index].kind === kind && order[index].team === side
    );
    if (slotIndex === undefined) return;
    let lane = null;
    if (kind === "PICK") {
      const candidate = player ? playerLanes.get(team)?.get(player) : "";
      if (candidate && !assignedLanes[side].has(candidate)) {
        lane = candidate;
        assignedLanes[side].add(candidate);
        importedCounts.positions += 1;
      }
      importedCounts.picks += 1;
    } else {
      importedCounts.bans += 1;
    }
    actions[slotIndex] = { id: champion.id, kind, team: side, lane };
    importedCounts.total += 1;
  });

  if (!importedCounts.total) {
    const detail = missingChampions.length ? ` 확인할 수 없는 챔피언: ${[...new Set(missingChampions)].join(", ")}` : "";
    throw new Error(`GAME ${gameNumber} Grid 밴픽을 적용하지 못했습니다.${detail}`);
  }

  const blueTeam = gameTeams.find((team) => String(team.side).toLowerCase() === "blue");
  const redTeam = gameTeams.find((team) => String(team.side).toLowerCase() === "red");
  const blueTeamName = String(blueTeam?.name || "");
  const redTeamName = String(redTeam?.name || "");
  const ourName = normalizedTeamName(state.ourTeam);
  const blueName = normalizedTeamName(blueTeamName);
  const redName = normalizedTeamName(redTeamName);
  const ourSide = blueName === ourName ? "BLUE"
    : redName === ourName ? "RED"
      : knownOpponentName && blueName === knownOpponentName ? "RED"
        : knownOpponentName && redName === knownOpponentName ? "BLUE"
          : "";
  const winner = gameTeams.find((team) => team.won === true || String(team.won).toLowerCase() === "true");
  const blueTeamValue = ourSide ? ourSide === "BLUE" ? "OUR" : "OPPONENT" : "미정";
  const opponentTeam = ourSide ? ourSide === "BLUE" ? redTeamName : blueTeamName : "";
  const ourGridTeam = ourSide === "BLUE" ? blueTeam : ourSide === "RED" ? redTeam : null;
  const result = ourSide && winner
    ? winner === ourGridTeam ? "승" : "패"
    : "미정";
  const titleVersion = typeof game.titleVersion === "string" ? game.titleVersion : game.titleVersion?.name || "";
  const sourcePatch = game.patchVersion || game.patch || seriesPatch;
  const patchVersion = titleVersion || (typeof sourcePatch === "string" ? sourcePatch : sourcePatch?.name || sourcePatch?.version || "");
  return {
    gameNumber,
    actions,
    blueTeamName,
    redTeamName,
    blueTeam: blueTeamValue,
    opponentTeam,
    firstPick,
    result,
    winner: Boolean(winner),
    ourSide,
    patchVersion: String(patchVersion || ""),
    startedAt: game.startedAt || "",
    importedCounts,
    missingChampions,
  };
}

async function applyGridSeries(gridState) {
  const sourceGames = gridState.games.map((game, index) => ({
    game,
    gameNumber: Number.isInteger(Number(game.sequenceNumber)) && Number(game.sequenceNumber) > 0
      ? Number(game.sequenceNumber)
      : index + 1,
  })).filter(({ game }) => Array.isArray(game.draftActions) && game.draftActions.length);
  if (!sourceGames.length) throw new Error("Grid 파일에서 밴픽 데이터가 있는 세트를 찾지 못했습니다.");

  const gameNumbers = sourceGames.map(({ gameNumber }) => gameNumber);
  if (new Set(gameNumbers).size !== gameNumbers.length) {
    throw new Error("Grid 파일에 중복된 세트 sequenceNumber가 있습니다.");
  }
  sourceGames.sort((a, b) => a.gameNumber - b.gameNumber);

  const importedSeriesId = String(gridState.id || "");
  const sameSeries = Boolean(importedSeriesId && importedSeriesId === state.seriesId);
  const knownOpponentName = sameSeries ? normalizedTeamName(state.opponentTeam) : "";
  const seriesPatch = gridState.patchVersion || gridState.patch;
  const importedGames = sourceGames.map(({ game, gameNumber }) =>
    prepareGridGameImport(game, gameNumber, knownOpponentName, seriesPatch));
  const firstGame = importedGames[0];
  const newSeriesId = importedSeriesId || (typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  if (!sameSeries) {
    state.gameDrafts = {};
    state.gameDraftHistory = {};
    state.gamePatches = {};
    state.matchOpponentTeams = {};
    state.gameMetadata = {};
    state.gameResults = {};
    state.seriesUsed = {};
  }
  state.seriesId = newSeriesId;
  state.gameNumber = firstGame.gameNumber;
  state.actions = Array(20).fill(null);
  state.actionHistory = [];

  const startedAt = firstGame.startedAt || gridState.startedAt;
  if (startedAt) {
    const matchDate = new Date(startedAt);
    if (!Number.isNaN(matchDate.getTime())) {
      state.date = `${matchDate.getFullYear()}-${String(matchDate.getMonth() + 1).padStart(2, "0")}-${String(matchDate.getDate()).padStart(2, "0")}`;
    }
  }

  importedGames.forEach((game) => {
    const gameKey = String(game.gameNumber);
    state.gameDrafts[gameKey] = game.actions.map((entry) => entry ? { ...entry } : null);
    state.gameDraftHistory[gameKey] = game.actions.flatMap((entry, index) => entry ? [index] : []);
    state.gamePatches[gameKey] = game.patchVersion;
    state.gameMetadata[gameKey] = normalizeGameMetadata(game);
    state.gameResults[gameKey] = game.result;
    state.matchOpponentTeams[String(matchStartGame(game.gameNumber))] = game.opponentTeam;
  });

  importedGames.forEach((game) => {
    const gameKey = String(game.gameNumber);
    const matchStart = matchStartGame(game.gameNumber);
    const previousPicks = Object.entries(state.gameDrafts)
      .filter(([number]) => Number(number) >= matchStart && Number(number) < game.gameNumber)
      .flatMap(([, actions]) => actions.filter((entry) => entry?.kind === "PICK").map((entry) => entry.id));
    state.seriesUsed[gameKey] = [...new Set(previousPicks)];
  });

  state.actions = state.gameDrafts[String(state.gameNumber)].map((entry) => entry ? { ...entry } : null);
  state.actionHistory = [...state.gameDraftHistory[String(state.gameNumber)]];
  state.patchVersion = state.gamePatches[String(state.gameNumber)] || "";
  state.opponentTeam = state.matchOpponentTeams[String(matchStartGame(state.gameNumber))] || "";
  state.blueTeam = firstGame.blueTeam;
  state.firstPick = firstGame.firstPick;
  state.result = firstGame.result;

  const missingInfo = [];
  let autoSavedCount = 0;
  const autoSavedRecordIds = [];
  importedGames.forEach((game) => {
    const gameKey = String(game.gameNumber);
    const metadata = state.gameMetadata[gameKey];
    if (game.result === "승" || game.result === "패") {
      if (!gameRecordReadinessIssues(game.gameNumber, state.gameDrafts[gameKey], metadata).length) {
        const record = upsertDraftRecord(game.gameNumber, state.gameDrafts[gameKey], metadata);
        autoSavedRecordIds.push(record.id);
        autoSavedCount += 1;
      }
    }
    const report = (message) => missingInfo.push(`GAME ${game.gameNumber}: ${message}`);
    if (!game.patchVersion) report("패치 버전이 파일에 없습니다.");
    if (!game.blueTeamName || !game.redTeamName) report("블루팀/레드팀 이름이 없습니다.");
    if (!game.ourSide) report(`우리 팀 이름을 확인해 주세요 (${[game.blueTeamName, game.redTeamName].filter(Boolean).join(" / ") || "팀 이름 없음"}).`);
    if (!game.firstPick || game.firstPick === "미정") report("sequenceNumber 1의 진영을 확인할 수 없습니다.");
    if (!game.winner || !game.ourSide) report("우리 팀 기준 승/패 결과를 확인할 수 없습니다.");
    if (game.importedCounts.positions < game.importedCounts.picks) {
      report(`픽 포지션 ${game.importedCounts.picks - game.importedCounts.positions}개를 자동 분류하지 못했습니다.`);
    }
    if (game.importedCounts.bans < 10) report(`밴 ${game.importedCounts.bans}/10개만 파일에 있습니다.`);
    if (game.importedCounts.invalidSides) report(`팀 진영을 확인할 수 없는 액션 ${game.importedCounts.invalidSides}개를 건너뛰었습니다.`);
    if (game.missingChampions.length) {
      report(`인식할 수 없는 챔피언: ${[...new Set(game.missingChampions)].join(", ")}`);
    }
  });

  const skippedGames = gridState.games.length - sourceGames.length;
  if (skippedGames) missingInfo.push(`밴픽 액션이 없어 건너뛴 세트 ${skippedGames}개`);
  $("match-date").value = state.date;
  $("patch-version").value = state.patchVersion;
  $("our-team").value = state.ourTeam;
  $("opponent-team").value = state.opponentTeam;
  $("blue-team").value = state.blueTeam;
  $("first-pick").value = state.firstPick;
  $("match-result").value = state.result;
  updateTeamChoices();
  updateRequiredFieldIndicators();
  updateGameLabel();
  if (!persistState() && sharedRecordsMode !== "remote") throw new Error("가져온 밴픽을 브라우저에 저장하지 못했습니다.");
  renderBoard();
  renderChampions();
  let sharedSaveError = "";
  if (autoSavedCount) {
    renderSavedRecords();
    try {
      await saveRecordsToSharedDb(autoSavedRecordIds);
    } catch (error) {
      sharedSaveError = error.message;
      console.error("Could not save imported scrim records to the shared sheet.", error);
    }
  }

  if (sharedSaveError) missingInfo.push(`공용 시트 저장 실패: ${sharedSaveError}`);
  const details = missingInfo.length
    ? `\n\n추가 확인/입력 필요:\n${missingInfo.map((item) => `• ${item}`).join("\n")}`
    : "\n\n밴픽과 팀 정보가 모두 확인되었습니다.";
  const savedNotice = autoSavedCount
    ? sharedSaveError ? ` 기록 ${autoSavedCount}세트를 불러왔지만 공용 저장에 실패했습니다.` : ` 기록 ${autoSavedCount}세트를 저장했습니다.`
    : "";
  showCenterPopup(`Grid에서 ${importedGames.length}세트 밴픽을 불러왔습니다.${savedNotice}${details}`, missingInfo.length ? "가져오기 완료 · 확인 필요" : "그리드 가져오기 완료");
}

function applyLegacyGridRows(rows) {
  if (!rows.length) throw new Error("그리드 JSON 데이터가 없거나 JSONL 형식이 올바르지 않습니다.");
  if (!championList.length) throw new Error("챔피언 데이터를 불러온 뒤 다시 시도해 주세요.");
  const gridRow = rows.find((item) => item?.seriesState && Array.isArray(item.seriesState.games)) || rows[0];
  const gridState = gridRow?.seriesState;
  const gridGame = Array.isArray(gridState?.games)
    ? gridState.games.find((game) => Array.isArray(game.draftActions) && game.draftActions.length) || gridState.games[0]
    : null;
  if (gridGame && Array.isArray(gridGame.draftActions)) {
    const importedGameNumber = Number(gridGame.sequenceNumber);
    if (Number.isInteger(importedGameNumber) && importedGameNumber > 0) state.gameNumber = importedGameNumber;
    const gameTeams = Array.isArray(gridGame.teams) ? gridGame.teams : [];
    const teamForDrafter = (drafterId) => gameTeams.find((team) => String(team.id) === String(drafterId));
    const sideFor = (action) => {
      const team = teamForDrafter(action.drafter?.id);
      const side = String(team?.side || "").toLowerCase();
      return side === "red" || side === "blue" ? side.toUpperCase() : "";
    };
    const playerLaneForAction = (sourceAction, team) => {
      const championName = sourceAction.draftable?.name || sourceAction.draftable?.id;
      const championId = resolveGridChampion(championName)?.id;
      const player = team?.players?.find((entry) => resolveGridChampion(entry.character?.name)?.id === championId);
      if (!player) return "";
      const roleValues = [
        sourceAction.lane,
        sourceAction.role,
        typeof sourceAction.position === "string" ? sourceAction.position : sourceAction.position?.lane || sourceAction.position?.role,
        sourceAction.draftable?.lane,
        sourceAction.draftable?.role,
        sourceAction.draftable?.position,
        player.lane,
        player.role,
        typeof player.position === "string" ? player.position : player.position?.lane || player.position?.role,
        ...(Array.isArray(player.roles) ? player.roles : [player.roles]),
      ];
      const lanes = [...new Set(roleValues.map((value) =>
        normalizeLane(typeof value === "object" ? value?.name || value?.lane || value?.role : value)
      ).filter(Boolean))];
      return lanes.length === 1 ? lanes[0] : "";
    };
    const firstPickAction = gridGame.draftActions.find((action) => Number(action.sequenceNumber) === 1);
    const firstPickSide = firstPickAction ? sideFor(firstPickAction) : "";
    state.firstPick = firstPickSide ? firstPickSide === "BLUE" ? "선픽" : "후픽" : "미정";

    const order = draftOrder();
    const actions = Array(20).fill(null);
    const stages = [
      { kind: "BAN", indices: [0, 1, 2, 3, 4, 5] },
      { kind: "PICK", indices: [6, 7, 8, 9, 10, 11] },
      { kind: "BAN", indices: [12, 13, 14, 15] },
      { kind: "PICK", indices: [16, 17, 18, 19] },
    ];
    let stageIndex = 0;
    let sawPick = false;
    let sawLateBan = false;
    let imported = 0;
    let importedBans = 0;
    let importedPicks = 0;
    let importedPositions = 0;
    const missingChampions = [];
    const assignedLanes = { BLUE: new Set(), RED: new Set() };
    const sortedDraftActions = [...gridGame.draftActions]
      .sort((a, b) => Number(a.sequenceNumber) - Number(b.sequenceNumber));
    sortedDraftActions.forEach((sourceAction) => {
      const kind = String(sourceAction.type || "").toUpperCase();
      if (kind !== "PICK" && kind !== "BAN") return;
      if (kind === "PICK") {
        if (sawLateBan) stageIndex = 3;
        else {
          sawPick = true;
          stageIndex = 1;
        }
      } else if (sawPick) {
        sawLateBan = true;
        stageIndex = 2;
      }
      const side = sideFor(sourceAction);
      if (!side) return;
      const championName = sourceAction.draftable?.name || sourceAction.draftable?.id;
      const champion = resolveGridChampion(championName);
      if (!champion) {
        if (championName) missingChampions.push(championName);
        return;
      }
      const stage = stages[stageIndex];
      const slotIndex = stage.indices.find((index) =>
        !actions[index] && order[index].kind === kind && order[index].team === side
      );
      if (slotIndex === undefined) return;
      let lane = null;
      if (kind === "PICK") {
        const candidate = playerLaneForAction(sourceAction, teamForDrafter(sourceAction.drafter?.id));
        if (candidate && !assignedLanes[side].has(candidate)) {
          lane = candidate;
          assignedLanes[side].add(candidate);
          importedPositions += 1;
        }
        importedPicks += 1;
      } else {
        importedBans += 1;
      }
      actions[slotIndex] = { id: champion.id, kind, team: side, lane };
      imported += 1;
    });
    if (!imported) {
      const detail = missingChampions.length ? ` 확인할 수 없는 챔피언: ${[...new Set(missingChampions)].join(", ")}` : "";
      throw new Error(`Grid 밴픽을 적용하지 못했습니다.${detail}`);
    }

    const blueTeam = gameTeams.find((team) => String(team.side).toLowerCase() === "blue");
    const redTeam = gameTeams.find((team) => String(team.side).toLowerCase() === "red");
    const teamsById = gameTeams;
    const findTeamName = (team) => teamsById.find((entry) => String(entry.id) === String(team?.id))?.name || team?.name || "";
    const blueTeamName = findTeamName(blueTeam);
    const redTeamName = findTeamName(redTeam);
    const normalizedTeamName = (name) => String(name || "").toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
    const ourName = normalizedTeamName(state.ourTeam);
    const blueName = normalizedTeamName(blueTeamName);
    const redName = normalizedTeamName(redTeamName);
    const importedSeriesId = String(gridState.id || "");
    const knownOpponentName = importedSeriesId && importedSeriesId === state.seriesId
      ? normalizedTeamName(state.opponentTeam)
      : "";
    const ourSide = blueName === ourName ? "BLUE"
      : redName === ourName ? "RED"
        : knownOpponentName && blueName === knownOpponentName ? "RED"
          : knownOpponentName && redName === knownOpponentName ? "BLUE"
            : "";
    const winner = gameTeams.find((team) => team.won === true);
    if (ourSide) {
      state.blueTeam = ourSide === "BLUE" ? "OUR" : "OPPONENT";
      state.opponentTeam = ourSide === "BLUE" ? redTeamName : blueTeamName;
      const ownGridTeam = ourSide === "BLUE" ? blueTeam : redTeam;
      state.result = winner ? String(winner.id) === String(ownGridTeam?.id) ? "승" : "패" : "미정";
    } else {
      state.blueTeam = "미정";
      state.opponentTeam = "";
      state.result = "미정";
    }
    const titleVersion = typeof gridGame.titleVersion === "string"
      ? gridGame.titleVersion
      : gridGame.titleVersion?.name || "";
    const sourcePatch = gridState.patchVersion || gridState.patch;
    const patchVersion = titleVersion || (typeof sourcePatch === "string"
      ? sourcePatch
      : sourcePatch?.name || sourcePatch?.version || "");
    if (patchVersion) {
      state.patchVersion = String(patchVersion);
      linkedPatchGames(state.gameNumber).forEach((game) => {
        state.gamePatches[String(game)] = state.patchVersion;
      });
    } else {
      state.patchVersion = "";
      linkedPatchGames(state.gameNumber).forEach((game) => {
        state.gamePatches[String(game)] = "";
      });
    }
    $("patch-version").value = state.patchVersion;
    $("opponent-team").value = state.opponentTeam;
    $("blue-team").value = state.blueTeam;
    $("first-pick").value = state.firstPick;
    $("match-result").value = state.result;
    updateGameLabel();
    const startedAt = gridGame.startedAt || gridState.startedAt;
    if (startedAt) {
      const matchDate = new Date(startedAt);
      if (!Number.isNaN(matchDate.getTime())) {
        state.date = `${matchDate.getFullYear()}-${String(matchDate.getMonth() + 1).padStart(2, "0")}-${String(matchDate.getDate()).padStart(2, "0")}`;
        $("match-date").value = state.date;
      }
    }
    state.seriesId = importedSeriesId || state.seriesId || "";
    state.matchOpponentTeams[String(matchStartGame(state.gameNumber))] = state.opponentTeam;
    state.actions = actions;
    state.actionHistory = actions.flatMap((entry, index) => entry ? [index] : []);
    state.gameMetadata[String(state.gameNumber)] = currentMetadataFromForm();
    state.gameResults[String(state.gameNumber)] = state.result;
    updateTeamChoices();
    updateRequiredFieldIndicators();
    if (!persistState()) throw new Error("가져온 밴픽을 브라우저에 저장하지 못했습니다.");
    renderBoard();
    renderChampions();
    const missingInfo = [];
    if (!patchVersion) missingInfo.push("패치 버전");
    if (!blueTeamName || !redTeamName) missingInfo.push("블루팀/레드팀 이름");
    if (!ourSide) missingInfo.push(`우리 팀과 Grid 팀 연결 및 상대 팀 선택 (${[blueTeamName, redTeamName].filter(Boolean).join(" / ") || "팀 이름 없음"})`);
    if (!firstPickSide) missingInfo.push("블루팀 선후픽");
    if (!winner || !ourSide) missingInfo.push("우리 팀 기준 승/패 결과");
    if (importedPositions < importedPicks) {
      missingInfo.push(`픽 카드 포지션 ${importedPicks - importedPositions}개 (Grid 파일에 포지션 역할 정보 없음)`);
    }
    if (importedBans < 10) missingInfo.push(`밴 ${10 - importedBans}개 (파일에 ${importedBans}/10개 포함)`);
    if (missingChampions.length) missingInfo.push(`인식할 수 없는 챔피언: ${[...new Set(missingChampions)].join(", ")}`);
    maybeAutoSaveCurrentGame();
    const missingText = missingInfo.length
      ? `\n\n추가 확인/입력 필요:\n${missingInfo.map((item) => `• ${item}`).join("\n")}`
      : "\n\n밴픽과 기록 정보가 모두 확인되었습니다.";
    showCenterPopup(`Grid 밴픽 ${imported}개 액션을 불러왔습니다.${missingText}`, missingInfo.length ? "가져오기 완료 · 확인 필요" : "그리드 가져오기 완료");
    return;
  }
  const row = rows.find((item) => {
    const keys = Object.keys(item).join(" ").toLowerCase();
    return /draft|pick|ban|champion|blue|red/.test(keys);
  }) || rows[0];

  const blueTeam = row.blueTeam || row.blue_team || row.blueTeamName || row.blueSide || "";
  const redTeam = row.redTeam || row.red_team || row.redTeamName || row.redSide || "";
  if (typeof blueTeam === "string" && blueTeam.trim()) {
    const normalizeTeamName = (name) => String(name || "").toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
    state.blueTeam = normalizeTeamName(blueTeam) === normalizeTeamName(state.ourTeam) ? "OUR" : "OPPONENT";
  }

  const firstPick = row.firstPick || row.first_pick || row.sideFirstPick || row.blueFirstPick;
  if (firstPick) state.firstPick = String(firstPick).includes("후") || /^second$/i.test(String(firstPick)) ? "후픽" : "선픽";

  const explicitActions = row.actions || row.draft || row.draftActions || row.picksAndBans;
  const actions = Array(20).fill(null);
  if (Array.isArray(explicitActions)) {
    explicitActions.slice(0, 20).forEach((item, index) => {
      if (!item) return;
      const champion = resolveGridChampion(championText(item));
      if (!champion) return;
      const kind = /ban/i.test(String(item.kind || item.type || "")) ? "BAN" : "PICK";
      const sideText = String(item.team || item.side || item.color || "").toLowerCase();
      const team = sideText.includes("red") || sideText.includes("레드") ? "RED" : "BLUE";
      const lane = normalizeLane(item.lane || item.position || item.role);
      actions[index] = { id: champion.id, kind, team, lane: kind === "PICK" ? lane : null };
    });
  } else {
    const blueBans = row.blueBans || row.bans?.blue || [];
    const redBans = row.redBans || row.bans?.red || [];
    const bluePicks = row.bluePicks || row.picks?.blue || [];
    const redPicks = row.redPicks || row.picks?.red || [];
    const fillLists = (kind, team, values) => {
      values.forEach((value, listIndex) => {
        const champion = resolveGridChampion(championText(value));
        if (!champion) return;
        const lane = normalizeLane(typeof value === "object" ? (value.lane || value.position || value.role) : "");
        for (let index = 0; index < DRAFT_SEQUENCE.length; index += 1) {
          const slotTeam = state.firstPick === "선픽"
            ? (DRAFT_SEQUENCE[index].team === "FIRST" ? "BLUE" : "RED")
            : (DRAFT_SEQUENCE[index].team === "FIRST" ? "RED" : "BLUE");
          if (DRAFT_SEQUENCE[index].kind === kind && slotTeam === team && !actions[index]) {
            actions[index] = { id: champion.id, kind, team, lane: kind === "PICK" ? lane : null };
            break;
          }
        }
      });
    };
    fillLists("BAN", "BLUE", blueBans);
    fillLists("BAN", "RED", redBans);
    fillLists("PICK", "BLUE", bluePicks);
    fillLists("PICK", "RED", redPicks);
  }

  const filled = actions.filter(Boolean).length;
  if (!filled) throw new Error("지원되는 밴픽 필드 또는 챔피언 이름을 찾지 못했습니다.");
  state.actions = actions;
  state.actionHistory = actions.flatMap((entry, index) => entry ? [index] : []);
  persistState();
  renderBoard();
  renderChampions();
  showCenterPopup(`그리드 파일을 불러왔습니다.\n${filled}개 슬롯에 데이터를 적용했습니다.`, "그리드 가져오기 완료");
}

async function applyGridRows(rows) {
  if (!rows.length) throw new Error("그리드 JSON 데이터가 없거나 JSONL 형식이 올바르지 않습니다.");
  if (!championList.length) throw new Error("챔피언 데이터를 불러온 뒤 다시 시도해 주세요.");
  const gridRow = rows.find((item) => item?.seriesState && Array.isArray(item.seriesState.games));
  if (gridRow) {
    await applyGridSeries(gridRow.seriesState);
    return;
  }
  applyLegacyGridRows(rows);
}

async function importGridFile(file) {
  try {
    let text = "";
    if (/\.zip$/i.test(file.name)) {
      if (!window.JSZip) throw new Error("ZIP 처리 라이브러리를 불러오지 못했습니다.");
      const zip = await window.JSZip.loadAsync(file);
      const candidates = Object.keys(zip.files).filter((name) => /\.(jsonl|json)$/i.test(name) && !zip.files[name].dir);
      if (!candidates.length) throw new Error("ZIP 안에 JSONL 또는 JSON 파일이 없습니다.");
      text = await zip.files[candidates[0]].async("text");
    } else {
      text = await file.text();
    }
    await applyGridRows(parseGridRows(text));
  } catch (error) {
    console.error("Could not import grid file.", error);
    showCenterPopup(error.message || "그리드 파일을 불러오지 못했습니다.", "그리드 가져오기 실패");
  }
}

function resetGame() {
  if (state.actions.some(Boolean) && !window.confirm("현재 세트의 밴픽을 모두 초기화할까요? 이미 저장한 기록은 그대로 보존됩니다.")) return;
  selectedSlotIndex = null;
  state.actions = Array(20).fill(null);
  state.actionHistory = [];
  state.result = "미정";
  $("match-result").value = "미정";
  updateRequiredFieldIndicators();
  persistState();
  renderBoard();
  renderChampions();
  showToast("현재 세트를 초기화했습니다.");
}

function initForm() {
  $("match-date").value = state.date;
  $("patch-version").value = state.patchVersion || "";
  $("our-team").value = state.ourTeam;
  $("opponent-team").value = state.opponentTeam;
  $("blue-team").value = state.blueTeam;
  $("first-pick").value = state.firstPick;
  $("match-result").value = state.result;
  $("scrim-notes").value = state.notes || "";
  updateRequiredFieldIndicators();
  updateTeamChoices();
  updateGameLabel();

  ["match-date", "patch-version", "our-team", "opponent-team", "blue-team", "first-pick"].forEach((id) => {
    $(id).addEventListener("input", () => syncMetadataFromForm(false));
    $(id).addEventListener("change", () => {
      syncMetadataFromForm();
      if (id === "our-team" || id === "opponent-team") updateTeamChoices();
    });
  });
  $("match-result").addEventListener("input", () => syncMetadataFromForm(false));
  $("match-result").addEventListener("change", () => {
    syncMetadataFromForm(false);
    if (state.result !== "승" && state.result !== "패") return;
    const issues = gameRecordReadinessIssues(state.gameNumber, state.actions, currentMetadataFromForm());
    if (issues.length) {
      updateRequiredFieldIndicators();
      persistState();
      showCenterPopup(`GAME ${state.gameNumber}: 기록을 자동 저장하기 전에 아래 항목을 설정해 주세요.\n\n${issues.map((issue) => `• ${issue}`).join("\n")}\n\n결과는 입력한 값으로 유지되며, 필수 정보가 모두 준비되면 기록이 자동 저장됩니다.`, "기록 준비 안내");
      return;
    }
    maybeAutoSaveCurrentGame(true);
  });
  $("scrim-notes").addEventListener("input", () => {
    state.notes = $("scrim-notes").value;
    persistState();
  });
  $("scrim-notes").addEventListener("change", () => {
    state.notes = $("scrim-notes").value;
    if (persistState()) maybeAutoSaveCurrentGame();
  });
  document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
  $("history-shortcut").addEventListener("click", () => setView("history"));
  $("grid-import-input").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) importGridFile(file);
    event.target.value = "";
  });
  $("center-popup-confirm").addEventListener("click", closeCenterPopup);
  $("center-popup-modal").addEventListener("click", (event) => {
    if (event.target === $("center-popup-modal")) closeCenterPopup();
  });
  $("history-undo").addEventListener("click", undoHistoryDelete);
  $("reset-game-button").addEventListener("click", resetGame);
  $("new-series-button").addEventListener("click", () => startNewSeries());
  $("next-game").addEventListener("click", () => changeGame(1));
  $("previous-game").addEventListener("click", () => changeGame(-1));
  $("undo-button").addEventListener("click", () => {
    const last = [...state.actionHistory].reverse().find((index) => state.actions[index]);
    if (last === undefined) showToast("취소할 밴픽이 없습니다.", "error");
    else clearFrom(last);
  });
  $("settings-button").addEventListener("click", openSettings);
  $("account-button").addEventListener("click", startGoogleLogin);
  $("settings-account-button").addEventListener("click", startGoogleLogin);
  $("shared-records-refresh").addEventListener("click", () => void refreshSharedRecords({ force: true }));
  document.querySelectorAll("[data-league-mode]").forEach((button) => {
    button.addEventListener("click", () => setLeagueMode(button.dataset.leagueMode));
  });
  renderLeagueModeButtons();
  $("admin-add-user-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const email = $("admin-user-email").value.trim();
    if (email) updateAllowedUser(email, "POST");
  });
  $("admin-roster-league").addEventListener("change", () => {
    $("admin-roster-team").value = DEFAULT_TEAM_BY_LEAGUE[$("admin-roster-league").value];
    renderAdminRosterEditor();
  });
  $("admin-roster-team").addEventListener("change", renderAdminRosterFields);
  $("admin-team-roster-form").addEventListener("submit", saveAdminTeamRoster);
  $("admin-roster-league").value = state.leagueMode;
  $("admin-roster-team").value = DEFAULT_TEAM_BY_LEAGUE[state.leagueMode];
  renderAdminRosterEditor();
  $("history-export").addEventListener("click", exportRecords);
  $("draft-history-sync-button").addEventListener("click", () => {
    void updateGridArchiveNow();
  });
  $("draft-history-load-more").addEventListener("click", () => {
    draftHistoryVisibleCount += 60;
    renderDraftHistory();
  });
  $("draft-history-game-one-filter").addEventListener("click", () => {
    draftHistoryGameOneOnly = !draftHistoryGameOneOnly;
    draftHistoryVisibleCount = 60;
    renderDraftHistory();
  });
  $("draft-history-first-pick-filter").addEventListener("click", () => {
    draftHistoryPickFilter = draftHistoryPickFilter === "FIRST" ? "ALL" : "FIRST";
    draftHistoryVisibleCount = 60;
    renderDraftHistory();
  });
  $("draft-history-second-pick-filter").addEventListener("click", () => {
    draftHistoryPickFilter = draftHistoryPickFilter === "SECOND" ? "ALL" : "SECOND";
    draftHistoryVisibleCount = 60;
    renderDraftHistory();
  });
  $("draft-history-filters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-draft-history-filter]");
    if (!button) return;
    draftHistoryFilter = button.dataset.draftHistoryFilter;
    draftHistoryVisibleCount = 60;
    renderDraftHistory();
  });
  $("draft-history-source-filters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-draft-history-source-filter]");
    if (!button) return;
    draftHistorySourceFilter = button.dataset.draftHistorySourceFilter;
    draftHistoryVisibleCount = 60;
    renderDraftHistory();
  });
  document.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", closeSettings));
  $("settings-modal").addEventListener("click", (event) => { if (event.target === $("settings-modal")) closeSettings(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("center-popup-modal").hidden) closeCenterPopup();
    if (event.key === "Escape" && !$("champion-pool-picker-modal").hidden) closeChampionPoolPicker();
    if (event.key === "Escape" && !$("temporary-champion-modal").hidden) closeTemporaryChampionModal();
    if (event.key === "Escape" && !$("settings-modal").hidden) closeSettings();
    if (event.key === "Escape" && !$("roster-modal").hidden) closeRosterEditor();
    if (event.key === "Escape" && !$("champion-rate-modal").hidden) closeChampionRateDetails();
    if (event.key === "Escape" && !$("player-matchup-modal").hidden) closePlayerMatchupDetails();
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      event.preventDefault();
      $("champion-search").focus();
    }
  });
  document.querySelectorAll(".lane-tab").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeLane = button.dataset.lane;
      document.querySelectorAll(".lane-tab").forEach((tab) => tab.classList.toggle("active", tab === button));
      renderChampions();
    });
  });
  $("champion-search").addEventListener("input", (event) => {
    clearNoBanEnterSequence();
    state.search = event.target.value;
    renderChampions();
  });
  $("champion-search").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.repeat) return;
    const input = $("champion-search");
    if (input.value.trim() === "") {
      const step = draftSelectionStep();
      if (actionAt(step)?.kind !== "BAN") {
        clearNoBanEnterSequence();
        return;
      }
      event.preventDefault();
      if (noBanEnterTimerId !== null && noBanEnterStep === step) {
        clearNoBanEnterSequence();
        $("champion-grid").querySelector(".no-ban-card:not(:disabled)")?.click();
        return;
      }
      clearNoBanEnterSequence();
      noBanEnterStep = step;
      noBanEnterTimerId = window.setTimeout(clearNoBanEnterSequence, 700);
      return;
    }
    clearNoBanEnterSequence();
    const matches = $("champion-grid").querySelectorAll(".champion-card:not(:disabled), .champion-text-button:not(.champion-pool-add-button):not(:disabled), .no-ban-card:not(:disabled)");
    const uniqueMatches = new Map();
    Array.from(matches).forEach((match, index) => {
      const key = match.dataset.championId || (match.classList.contains("no-ban-card") ? "NO_BAN" : `match-${index}`);
      if (!uniqueMatches.has(key)) uniqueMatches.set(key, match);
    });
    if (uniqueMatches.size !== 1) return;
    event.preventDefault();
    uniqueMatches.values().next().value.click();
  });
  $("champion-search").addEventListener("blur", clearNoBanEnterSequence);
  document.querySelectorAll("[data-champion-view-mode]").forEach((button) => {
    button.addEventListener("click", () => setChampionListViewMode(button.dataset.championViewMode));
  });
  $("champion-pool-picker-search").addEventListener("input", renderChampionPoolPicker);
  $("champion-pool-picker-lane").addEventListener("change", renderChampionPoolPicker);
  document.querySelectorAll("[data-close-champion-pool-picker]").forEach((button) => {
    button.addEventListener("click", closeChampionPoolPicker);
  });
  $("champion-pool-picker-modal").addEventListener("click", (event) => {
    if (event.target === $("champion-pool-picker-modal")) closeChampionPoolPicker();
  });
  $("temporary-champion-add-button").addEventListener("click", openTemporaryChampionModal);
  $("register-temporary-champion").addEventListener("click", registerTemporaryChampion);
  $("temporary-champion-name").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      registerTemporaryChampion();
    }
  });
  document.querySelectorAll("[data-close-temporary-champion]").forEach((button) => {
    button.addEventListener("click", closeTemporaryChampionModal);
  });
  $("temporary-champion-modal").addEventListener("click", (event) => {
    if (event.target === $("temporary-champion-modal")) closeTemporaryChampionModal();
  });
  $("stats-view-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-stats-view]");
    if (!button) return;
    statsActiveView = button.dataset.statsView;
    renderStats();
  });
  $("stats-view-tabs").addEventListener("keydown", (event) => {
    const buttons = [...$("stats-view-tabs").querySelectorAll("[data-stats-view]")];
    const currentIndex = buttons.indexOf(document.activeElement);
    if (currentIndex < 0) return;
    const nextIndex = event.key === "ArrowRight"
      ? (currentIndex + 1) % buttons.length
      : event.key === "ArrowLeft"
        ? (currentIndex + buttons.length - 1) % buttons.length
        : event.key === "Home" ? 0
          : event.key === "End" ? buttons.length - 1 : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    statsActiveView = buttons[nextIndex].dataset.statsView;
    renderStats();
    buttons[nextIndex].focus();
  });
  ["stats-team-filter", "stats-game-filter", "stats-pick-filter", "stats-side-filter", "stats-type-filter"].forEach((id) => {
    $(id).addEventListener("change", renderStats);
  });
  $("champion-rate-search").addEventListener("input", renderChampionRates);
  $("champion-rate-analysis-toggles").addEventListener("click", (event) => {
    const button = event.target.closest("[data-champion-rate-mode]");
    if (!button) return;
    championRateActiveMode = button.dataset.championRateMode;
    renderChampionRates();
  });
  const multiMatchupSlots = $("champion-rate-multi-slots");
  multiMatchupSlots.addEventListener("focusin", (event) => {
    const input = event.target.closest("[data-multi-matchup-team]:not([data-multi-matchup-clear])");
    if (input) {
      input.select();
      renderChampionRateMultiSuggestions(input);
    }
  });
  multiMatchupSlots.addEventListener("input", (event) => {
    const input = event.target.closest("input[data-multi-matchup-team]");
    if (!input) return;
    const { multiMatchupTeam: team, multiMatchupPosition: position } = input.dataset;
    championRateMultiMatchupSelections[team][position] = "";
    input.parentElement.parentElement.querySelector(".champion-rate-multi-clear").disabled = true;
    renderChampionRateMultiSuggestions(input);
    renderChampionRateMultiMatchupResults(championRateMultiMatchupRows);
  });
  multiMatchupSlots.addEventListener("focusout", (event) => {
    const input = event.target.closest("input[data-multi-matchup-team]");
    if (!input) return;
    const suggestions = input.parentElement.querySelector(".champion-rate-multi-suggestions");
    window.setTimeout(() => {
      suggestions.hidden = true;
      input.setAttribute("aria-expanded", "false");
    }, 120);
  });
  multiMatchupSlots.addEventListener("keydown", (event) => {
    const input = event.target.closest("input[data-multi-matchup-team]");
    if (!input) return;
    const suggestions = input.parentElement.querySelector(".champion-rate-multi-suggestions");
    if (event.key === "Escape") {
      suggestions.hidden = true;
      input.setAttribute("aria-expanded", "false");
    } else if (event.key === "Enter" && !suggestions.hidden) {
      event.preventDefault();
      suggestions.querySelector("[data-multi-matchup-champion]")?.click();
    }
  });
  multiMatchupSlots.addEventListener("click", (event) => {
    const option = event.target.closest("[data-multi-matchup-champion]");
    if (option) {
      const input = option.closest(".champion-rate-multi-input-wrap").querySelector("input");
      const { multiMatchupTeam: team, multiMatchupPosition: position } = input.dataset;
      const selectedElsewhere = Object.entries(championRateMultiMatchupSelections)
        .flatMap(([selectedTeam, slots]) => Object.entries(slots)
          .filter(([selectedPosition]) => selectedTeam !== team || selectedPosition !== position)
          .map(([, champion]) => champion))
        .filter(Boolean);
      if (selectedElsewhere.some((champion) => championRateSameChampion(champion, option.dataset.multiMatchupChampion))) return;
      championRateMultiMatchupSelections[team][position] = option.dataset.multiMatchupChampion;
      renderChampionRates();
      return;
    }
    const clear = event.target.closest("[data-multi-matchup-clear]");
    if (!clear || clear.disabled) return;
    championRateMultiMatchupSelections[clear.dataset.multiMatchupTeam][clear.dataset.multiMatchupPosition] = "";
    renderChampionRates();
  });
  $("champion-rate-multi-reset").addEventListener("click", () => {
    Object.values(championRateMultiMatchupSelections).forEach((slots) => {
      Object.keys(slots).forEach((position) => { slots[position] = ""; });
    });
    renderChampionRates();
  });
  $("champion-rate-position-buttons").addEventListener("click", (event) => {
    const button = event.target.closest("[data-champion-rate-position]");
    if (!button || button.disabled) return;
    championRateSelectedLane = button.dataset.championRatePosition;
    renderChampionRates();
  });
  $("champion-rate-game-filter").addEventListener("change", renderChampionRates);
  ["player-matchup-player-one", "player-matchup-player-two"].forEach((id) => {
    const input = $(id);
    const wrapper = input.closest(".player-matchup-player-field");
    input.addEventListener("focus", () => {
      playerMatchupActiveInput = id;
      playerMatchupSuggestionsOpen = true;
      playerMatchupSuggestionIndex = -1;
      playerMatchupSelectedTeam = "";
      renderPlayerMatchupSuggestions();
    });
    input.addEventListener("input", () => {
      playerMatchupActiveInput = id;
      playerMatchupSuggestionIndex = -1;
      playerMatchupSelectedTeam = "";
      const exactPlayer = playerMatchupNames.find((name) => playerNameKey(name) === playerNameKey(input.value));
      if (exactPlayer) {
        input.value = exactPlayer;
        playerMatchupSuggestionsOpen = false;
      } else {
        playerMatchupSuggestionsOpen = true;
      }
      renderPlayerMatchups();
    });
    input.addEventListener("keydown", handlePlayerMatchupInputKeydown);
    wrapper.addEventListener("focusout", (event) => {
      if (!wrapper.contains(event.relatedTarget) && playerMatchupActiveInput === id) {
        closePlayerMatchupSuggestions();
      }
    });
  });
  document.addEventListener("pointerdown", (event) => {
    if (playerMatchupSuggestionsOpen && !event.target.closest(".player-matchup-player-field")) {
      closePlayerMatchupSuggestions();
    }
  });
  ["player-matchup-champion-one-filter", "player-matchup-champion-two-filter"].forEach((id) => {
    $(id).addEventListener("change", renderPlayerMatchups);
  });
  $("player-matchup-pick-filter").addEventListener("click", (event) => {
    const button = event.target.closest("[data-player-matchup-pick]");
    if (!button) return;
    playerMatchupPickFilter = button.dataset.playerMatchupPick;
    renderPlayerMatchups();
  });
  document.querySelectorAll("[data-player-matchup-source]").forEach((button) => {
    button.addEventListener("click", () => {
      playerMatchupIncludeScrims = button.dataset.playerMatchupSource === "ALL";
      renderPlayerMatchups();
    });
  });
  $("player-matchup-modal-close").addEventListener("click", closePlayerMatchupDetails);
  $("player-matchup-modal").addEventListener("click", (event) => {
    if (event.target === $("player-matchup-modal")) closePlayerMatchupDetails();
  });
  $("champion-rate-pick-filter").addEventListener("click", (event) => {
    const button = event.target.closest("[data-champion-rate-pick]");
    if (!button) return;
    championRatePickFilter = button.dataset.championRatePick;
    renderChampionRates();
  });
  $("champion-rate-other-patches").addEventListener("click", () => {
    championRateOtherPatchesOpen = !championRateOtherPatchesOpen;
    renderChampionRates();
  });
  $("stats-other-patches").addEventListener("click", () => {
    statsOtherPatchesOpen = !statsOtherPatchesOpen;
    renderStats();
  });
  $("champion-rate-leagues").addEventListener("click", (event) => {
    const button = event.target.closest("[data-champion-rate-league]");
    if (!button) return;
    const selected = button.dataset.championRateLeague;
    if (selected === "ALL") {
      const availableLeagues = getAvailableChampionRateLeagues();
      const allSelected = availableLeagues.every((league) => championRateLeagues.has(league));
      availableLeagues.forEach((league) => {
        if (allSelected) championRateLeagues.delete(league);
        else championRateLeagues.add(league);
      });
    } else if (championRateLeagues.has(selected)) {
      championRateLeagues.delete(selected);
    } else {
      championRateLeagues.add(selected);
    }
    renderChampionRates();
  });
  $("champion-rate-modal-close").addEventListener("click", closeChampionRateDetails);
  $("champion-rate-modal").addEventListener("click", (event) => {
    if (event.target === $("champion-rate-modal")) closeChampionRateDetails();
  });
  $("stats-league-filter").addEventListener("click", (event) => {
    const button = event.target.closest("[data-stats-league]");
    if (!button) return;
    const selected = button.dataset.statsLeague;
    if (selected === "ALL") {
      const availableLeagues = analysisLeagueFiltersForMode().map(({ value }) => value);
      const allSelected = availableLeagues.every((league) => statsLeagues.has(league));
      availableLeagues.forEach((league) => {
        if (allSelected) statsLeagues.delete(league);
        else statsLeagues.add(league);
      });
    } else if (statsLeagues.has(selected)) {
      statsLeagues.delete(selected);
    } else {
      statsLeagues.add(selected);
    }
    renderStats();
  });
  $("roster-info-button").addEventListener("click", () => showToast("라이엇 Data Dragon 이미지와 한국어 이름을 사용합니다. ‘리스트 편집’에서 포지션별 챔피언 풀을 관리할 수 있어요.", "success", 5200));
  $("roster-edit-button").addEventListener("click", openRosterEditor);
  $("apply-pool-button").addEventListener("click", applyChampionPools);
  $("restore-pool-button").addEventListener("click", () => {
    writePoolEditor(defaultChampionPools());
    showToast(`${state.leagueMode} 기본 챔피언 목록을 불러왔습니다.`);
  });
  document.querySelectorAll("[data-close-roster]").forEach((button) => button.addEventListener("click", closeRosterEditor));
  $("roster-modal").addEventListener("click", (event) => { if (event.target === $("roster-modal")) closeRosterEditor(); });
  document.body.addEventListener("click", (event) => {
    if (event.target.closest("[data-go-draft]")) setView("draft");
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const external = JSON.parse(event.newValue);
      if (sharedRecordsMode === "remote") {
        void refreshSharedRecords({ notify: false });
        return;
      }
      state.records = Array.isArray(external.records) ? external.records.map(normalizeLocalRecord) : state.records;
      state.historyUndo = Array.isArray(external.historyUndo) ? external.historyUndo.slice(-50) : state.historyUndo;
      updateTeamChoices();
      renderHistory();
      renderDraftHistory();
      renderStats();
    } catch (error) {
      console.error("Could not apply shared browser storage update.", error);
    }
  });
  window.addEventListener("focus", () => {
    const rolledOver = checkScrimDate();
    scheduleScrimDateRollover();
    if (!rolledOver && sharedRecordsMode === "remote") void refreshSharedRecords({ notify: false });
    maybeRunScheduledGridSync();
    scheduleGridArchiveSync();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    checkScrimDate();
    scheduleScrimDateRollover();
    maybeRunScheduledGridSync();
    scheduleGridArchiveSync();
  });
  window.addEventListener("pagehide", () => {
    clearScrimDateRolloverTimer();
    if (gridSyncTimerId !== null) window.clearTimeout(gridSyncTimerId);
  });
  window.addEventListener("pageshow", () => {
    checkScrimDate();
    scheduleScrimDateRollover();
    maybeRunScheduledGridSync();
    scheduleGridArchiveSync();
  });
  window.setInterval(() => {
    if (sharedRecordsMode === "remote" && document.visibilityState === "visible") {
      void refreshSharedRecords({ notify: false });
    }
  }, 60_000);
}

async function init() {
  loadState();
  initForm();
  renderGridSyncTimestamp();
  void loadPublishedGridSyncTimestamp()
    .then((timestamp) => {
      if (timestamp) rememberGridSyncTimestamp(timestamp);
    })
    .catch((error) => console.warn("Could not read published GRID sync time.", error));
  checkScrimDate();
  scheduleScrimDateRollover();
  try {
    gridArchiveMatches = await loadGridArchiveMatches();
  } catch {
    gridArchiveMatches = [];
  }
  try {
    gridScrimArchiveMatches = await loadGridScrimArchiveMatches();
  } catch (error) {
    console.warn("Authenticated KRX SCRIM archive unavailable; using the existing archive.", error);
  }
  renderBoard();
  renderHistory();
  renderDraftHistory();
  updateSettingsAuthStatus();
  await Promise.all([loadChampions(), loadAuthSession()]);
  await loadTeamRosters({ notify: true });
  const defaultLeagueMode = authenticatedUser?.defaultLeagueMode === "LCK CL" ? "LCK CL" : "LCK";
  if (state.leagueMode !== defaultLeagueMode) setLeagueMode(defaultLeagueMode);
  setView("history");
  await refreshSharedRecords();
  renderHistory();
  renderRecordViews();
  maybeRunScheduledGridSync();
  scheduleGridArchiveSync();
}

init();
