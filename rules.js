/* Shared Ludo rules used by the browser game and Node verification. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LudoRules = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TRACK_LENGTH = 52;
  const GOAL = 57;
  // Matches the confirmed board: Yellow, Red, Green, Blue clockwise.
  const COLORS = Object.freeze(["yellow", "red", "green", "blue"]);
  const START_INDEX = Object.freeze({ yellow: 0, red: 13, green: 26, blue: 39 });
  const SAFE_SQUARES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

  function isValidPlayerCount(count) {
    return count === 2 || count === 4;
  }

  function colorsForPlayerCount(count) {
    if (count === 2) return ["yellow", "green"];
    if (count === 4) return [...COLORS];
    throw new RangeError("BEYER LUDO unterstützt zwei oder vier Spieler.");
  }

  function absOf(color, position) {
    const start = START_INDEX[color];
    if (start === undefined) throw new RangeError("Unbekannte Spielfarbe.");
    return (start + position) % TRACK_LENGTH;
  }

  function countOnTrack(players, absolute) {
    let count = 0;
    for (const player of players) {
      for (const position of player.pieces) {
        if (position >= 0 && position < TRACK_LENGTH && absOf(player.color, position) === absolute) count++;
      }
    }
    return count;
  }

  function legal(players, playerIndex, pieceIndex, dice) {
    const player = players[playerIndex];
    if (!player || !Number.isInteger(pieceIndex) || pieceIndex < 0 || pieceIndex > 3) return false;
    if (!Number.isInteger(dice) || dice < 1 || dice > 6) return false;
    const position = player.pieces[pieceIndex];
    if (position === GOAL) return false;
    if (position === -1) return dice === 6 && countOnTrack(players, START_INDEX[player.color]) < 2;
    if (position + dice > GOAL) return false;

    // Two pieces on one outer-track square form a blockade. It cannot be
    // entered or crossed; the private home lane has no blockades.
    for (let step = 1; step <= dice; step++) {
      const progress = position + step;
      if (progress >= TRACK_LENGTH) break;
      if (countOnTrack(players, absOf(player.color, progress)) >= 2) return false;
    }
    return true;
  }

  function validMoves(players, playerIndex, dice) {
    if (!players[playerIndex] || !Number.isInteger(dice) || dice < 1 || dice > 6) return [];
    return players[playerIndex].pieces.map((_, index) => index)
      .filter((index) => legal(players, playerIndex, index, dice));
  }

  function applyMove(players, playerIndex, pieceIndex, dice) {
    if (!legal(players, playerIndex, pieceIndex, dice)) throw new Error("Dieser Zug ist nicht erlaubt.");
    const player = players[playerIndex];
    const from = player.pieces[pieceIndex];
    const to = from === -1 ? 0 : from + dice;
    player.pieces[pieceIndex] = to;

    let captured = 0;
    if (to < TRACK_LENGTH) {
      const absolute = absOf(player.color, to);
      if (!SAFE_SQUARES.has(absolute)) {
        for (const opponent of players) {
          if (opponent === player) continue;
          for (let index = 0; index < opponent.pieces.length; index++) {
            const position = opponent.pieces[index];
            if (position >= 0 && position < TRACK_LENGTH && absOf(opponent.color, position) === absolute) {
              opponent.pieces[index] = -1;
              captured++;
            }
          }
        }
      }
    }

    const reachedGoal = to === GOAL;
    const won = player.pieces.every((position) => position === GOAL);
    return { from, to, captured, reachedGoal, won, bonus: !won && (dice === 6 || captured > 0 || reachedGoal) };
  }

  function resolveSixStreak(previousCount, dice) {
    if (dice !== 6) return { sixCount: 0, forfeitsTurn: false };
    const sixCount = previousCount + 1;
    return sixCount >= 3
      ? { sixCount: 0, forfeitsTurn: true }
      : { sixCount, forfeitsTurn: false };
  }

  function nextTurn(turn, playerCount) {
    if (!isValidPlayerCount(playerCount)) throw new RangeError("Es sind nur zwei oder vier Spieler erlaubt.");
    return (turn + 1) % playerCount;
  }

  return {
    TRACK_LENGTH, GOAL, COLORS, START_INDEX, SAFE_SQUARES,
    isValidPlayerCount, colorsForPlayerCount, absOf, countOnTrack,
    legal, validMoves, applyMove, resolveSixStreak, nextTurn,
  };
});
