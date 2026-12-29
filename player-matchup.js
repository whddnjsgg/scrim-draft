(function exposePlayerMatchup(root) {
  const LANES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
  const ROSTER_2027 = {
    LCK: {
      T1: { TOP: ["Zeus"], JUNGLE: ["Oner"], MID: ["Faker"], ADC: ["Peyz"], SUPPORT: ["Keria"] },
      GEN: { TOP: ["Siwoo"], JUNGLE: ["Sharvel"], MID: ["Chovy"], ADC: ["Ruler"], SUPPORT: ["Cloud"] },
      HLE: { TOP: ["Kiin"], JUNGLE: ["Canyon"], MID: ["Zeka"], ADC: ["Gumayusi"], SUPPORT: ["Career"] },
      DK: { TOP: ["Doran"], JUNGLE: ["Kanavi"], MID: ["ShowMaker"], ADC: ["Smash"], SUPPORT: ["Delight"] },
      KT: { TOP: ["PerfecT"], JUNGLE: ["Raptor"], MID: ["Bdd"], ADC: ["Taeyoon"], SUPPORT: ["Kellin"] },
      KRX: { TOP: ["Haetae"], JUNGLE: ["Lucid"], MID: ["Scout"], ADC: ["Viper"], SUPPORT: ["Duro"] },
      NS: { TOP: ["Kingen"], JUNGLE: ["Pyosik"], MID: ["Calix"], ADC: ["Deft"], SUPPORT: ["Andil"] },
      DNS: { TOP: ["DuDu"], JUNGLE: ["Cuzz"], MID: ["Ucal"], ADC: ["deokdam"], SUPPORT: ["Bluffing"] },
      BFX: { TOP: ["Thanatos"], JUNGLE: ["Vincenzo"], MID: ["VicLa"], ADC: ["Noah"], SUPPORT: ["Quantum"] },
      BRO: { TOP: ["Casting"], JUNGLE: ["GIDEON"], MID: ["Roamer", "SeTab"], ADC: ["Teddy"], SUPPORT: ["Namgung"] },
    },
    "LCK CL": {
      "T1 CL": { TOP: ["Guardian"], JUNGLE: ["Painter"], MID: ["Crow", "Solbon"], ADC: ["Eclipse"], SUPPORT: ["Aether"] },
      "KT CL": { TOP: ["Sero"], JUNGLE: ["Courage", "SMITE"], MID: ["Cracker"], ADC: ["FenRir"], SUPPORT: ["Flow"] },
      "KRX CL": { TOP: ["Kangin"], JUNGLE: ["DDoiV"], MID: ["AKaJe"], ADC: ["LazyFeel"], SUPPORT: ["Minous"] },
      "DNS CL": { TOP: ["Junu"], JUNGLE: ["Carim", "Soft"], MID: ["Flip"], ADC: ["Jinbeom"], SUPPORT: ["Luon"] },
      "NS CL": { TOP: ["Janus"], JUNGLE: ["MihawK"], MID: ["Kemish"], ADC: ["Lucy"], SUPPORT: ["Pollu"] },
      "BFX CL": { TOP: ["Lancer"], JUNGLE: ["Grizzly"], MID: ["Ivory"], ADC: ["Paduck"], SUPPORT: ["Berr"] },
      "HLE CL": { TOP: ["Panther"], JUNGLE: ["Jackal"], MID: ["Heru"], ADC: ["Pyeonsik"], SUPPORT: ["Way", "Hailstone"] },
      "BRO CL": { TOP: ["nonnein"], JUNGLE: ["IDEA"], MID: ["Garden"], ADC: ["OddEye"], SUPPORT: ["PlanB"] },
    },
  };

  function playerNameKey(name) {
    return String(name || "").trim().toLocaleLowerCase("ko").replace(/\s+/g, "");
  }

  function normalizePosition(value) {
    const text = String(value || "").trim().toLocaleLowerCase("ko");
    if (["top", "탑", "toplane", "top lane"].includes(text)) return "TOP";
    if (["jungle", "jungler", "jng", "jgl", "jug", "정글", "jg"].includes(text)) return "JUNGLE";
    if (["mid", "middle", "미드", "미들"].includes(text)) return "MID";
    if (["adc", "bot", "bottom", "원딜", "바텀"].includes(text)) return "ADC";
    if (["support", "sup", "supp", "서폿", "서폿터"].includes(text)) return "SUPPORT";
    return "";
  }

  function playerMatchupPositionKey(row) {
    const position = normalizePosition(row.position);
    return position ? `${row.league}|${row.id}|${position}` : "";
  }

  function playerMatchupSideKey(row) {
    const side = String(row.side || "").trim().toLocaleUpperCase("en");
    return side === "BLUE" || side === "RED" ? side : "";
  }

  function playerNameForRow(row) {
    return String(row.player || row.playerName || row.playername || row.player_name || "").trim();
  }

  function opponentPlayerNameForRow(row) {
    return String(
      row.opponentPlayer || row.oppPlayer || row.enemyPlayer || row.opponentName || row.opponent_player || "",
    ).trim();
  }

  function playerMatchupOpponentForRow(row, rowsByMatchPosition) {
    const opponents = rowsByMatchPosition.get(playerMatchupPositionKey(row)) || [];
    const side = playerMatchupSideKey(row);
    const teamKey = String(row.team || row.teamName || "").toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
    return opponents.find((candidate) => {
      if (candidate === row
        || playerNameKey(playerNameForRow(candidate)) === playerNameKey(playerNameForRow(row))) return false;
      const candidateSide = playerMatchupSideKey(candidate);
      if (side && candidateSide) return side !== candidateSide;
      const candidateTeamKey = String(candidate.team || candidate.teamName || "")
        .toLocaleLowerCase("ko").replace(/[^a-z0-9가-힣]/g, "");
      return Boolean(teamKey && candidateTeamKey && teamKey !== candidateTeamKey);
    }) || null;
  }

  function rosterPlayersForTeam(league, teamCode) {
    const roster = ROSTER_2027[league]?.[teamCode];
    return roster ? LANES.flatMap((lane) => roster[lane] || []) : [];
  }

  function allRosterPlayerKeys() {
    return new Set(Object.values(ROSTER_2027).flatMap((league) => (
      Object.values(league).flatMap((roster) => LANES.flatMap((lane) => (
        (roster[lane] || []).map(playerNameKey)
      )))
    )));
  }

  function sortPlayerNames(names) {
    const rosterOrder = new Map();
    const rosterNames = new Map();
    Object.values(ROSTER_2027).forEach((league) => {
      Object.values(league).forEach((roster) => {
        LANES.forEach((lane, laneIndex) => {
          (roster[lane] || []).forEach((name, playerIndex) => {
            const key = playerNameKey(name);
            rosterOrder.set(key, laneIndex * 100 + playerIndex);
            rosterNames.set(key, name);
          });
        });
      });
    });

    const uniqueNames = new Map();
    names.forEach((name) => {
      const key = playerNameKey(name);
      if (key) uniqueNames.set(key, rosterNames.get(key) || uniqueNames.get(key) || name);
    });
    return [...uniqueNames.values()].sort((left, right) => {
      const leftOrder = rosterOrder.get(playerNameKey(left));
      const rightOrder = rosterOrder.get(playerNameKey(right));
      if (leftOrder !== undefined || rightOrder !== undefined) {
        if (leftOrder === undefined) return 1;
        if (rightOrder === undefined) return -1;
        if (leftOrder !== rightOrder) return leftOrder - rightOrder;
      }
      return left.localeCompare(right, "ko");
    });
  }

  const api = {
    ROSTER_2027,
    allRosterPlayerKeys,
    normalizePosition,
    opponentPlayerNameForRow,
    playerMatchupOpponentForRow,
    playerMatchupPositionKey,
    playerMatchupSideKey,
    playerNameForRow,
    playerNameKey,
    rosterPlayersForTeam,
    sortPlayerNames,
  };
  root.PlayerMatchup = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
