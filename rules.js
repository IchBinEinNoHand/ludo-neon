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
  // Fixed 15x15 board geometry. Coordinates are [row, column], zero-based.
  const TRACK_PATH = Object.freeze([
    // Standard clockwise Ludo perimeter: 13 cells per side section.
    ...Array.from({ length: 5 }, (_, i) => [6, i + 1]),
    ...Array.from({ length: 6 }, (_, i) => [5 - i, 6]),
    [0, 7], [0, 8],
    ...Array.from({ length: 5 }, (_, i) => [i + 1, 8]),
    ...Array.from({ length: 6 }, (_, i) => [6, i + 9]),
    [7, 14], [8, 14],
    ...Array.from({ length: 5 }, (_, i) => [8, 13 - i]),
    ...Array.from({ length: 6 }, (_, i) => [i + 9, 8]),
    [14, 7], [14, 6],
    ...Array.from({ length: 5 }, (_, i) => [13 - i, 6]),
    ...Array.from({ length: 6 }, (_, i) => [8, 5 - i]),
    [7, 0], [6, 0],
  ].map(([row, col]) => Object.freeze([row, col])));
  // Each home token is centered on one of the four line intersections that
  // frame the middle 2x2 block inside the 4x4 home pad.
  const HOME_SLOTS = Object.freeze({
    yellow: Object.freeze([[2,2],[2,4],[4,2],[4,4]].map(Object.freeze)),
    red: Object.freeze([[2,11],[2,13],[4,11],[4,13]].map(Object.freeze)),
    blue: Object.freeze([[11,2],[11,4],[13,2],[13,4]].map(Object.freeze)),
    green: Object.freeze([[11,11],[11,13],[13,11],[13,13]].map(Object.freeze)),
  });
  const HOME_LANES = Object.freeze({
    // Each lane begins immediately after that color completes its 52-cell lap:
    // yellow enters from the west, red from the north, green from the east,
    // and blue from the south. The final square touches its matching goal wedge.
    yellow: Object.freeze([[7,1],[7,2],[7,3],[7,4],[7,5]].map(Object.freeze)),
    red: Object.freeze([[1,7],[2,7],[3,7],[4,7],[5,7]].map(Object.freeze)),
    green: Object.freeze([[7,13],[7,12],[7,11],[7,10],[7,9]].map(Object.freeze)),
    blue: Object.freeze([[13,7],[12,7],[11,7],[10,7],[9,7]].map(Object.freeze)),
  });
  // Finished pieces rest in the center wedge reached by their home lane.
  const CENTER_GOAL_SLOTS = Object.freeze({
    yellow: Object.freeze([7,6]),
    red: Object.freeze([6,7]),
    green: Object.freeze([7,8]),
    blue: Object.freeze([8,7]),
  });
  // SVG points are [x, y] in a 100x100 central goal. Each color is aligned
  // with its home lane; the wide side faces the lane and the tip meets center.
  const CENTER_TRIANGLES = Object.freeze({
    yellow: Object.freeze([[0,0],[0,100],[50,50]].map(Object.freeze)),
    red: Object.freeze([[0,0],[100,0],[50,50]].map(Object.freeze)),
    green: Object.freeze([[100,0],[100,100],[50,50]].map(Object.freeze)),
    blue: Object.freeze([[0,100],[100,100],[50,50]].map(Object.freeze)),
  });
  const STAR_SQUARES = Object.freeze([8, 21, 34, 47]);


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

  function boardCoordinate(color, position, pieceIndex = 0) {
    if (!Object.prototype.hasOwnProperty.call(START_INDEX, color)) return null;
    if (!Number.isInteger(position) || position < -1 || position > GOAL) return null;
    if (position === -1) return HOME_SLOTS[color][pieceIndex] ?? null;
    if (position < TRACK_LENGTH) return TRACK_PATH[absOf(color, position)];
    if (position < GOAL) return HOME_LANES[color][position - TRACK_LENGTH] ?? null;
    return CENTER_GOAL_SLOTS[color];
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
    TRACK_LENGTH, GOAL, COLORS, START_INDEX, SAFE_SQUARES, TRACK_PATH, HOME_SLOTS, HOME_LANES, CENTER_TRIANGLES, CENTER_GOAL_SLOTS, STAR_SQUARES,
    isValidPlayerCount, colorsForPlayerCount, absOf, boardCoordinate, countOnTrack,
    legal, validMoves, applyMove, resolveSixStreak, nextTurn,
  };
});
