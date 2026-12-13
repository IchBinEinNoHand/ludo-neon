/* LUDO NEON – gemeinsame Regel-Engine (Browser + Node-Tests).
 * Positionen: -1 = Haus, 0–51 = Rundkurs (relativ zum eigenen Startfeld),
 * 52–56 = eigener Zielweg, 57 = Ziel.
 * Die Regeln entsprechen den serverseitigen Supabase-RPCs (online-game-migration.sql).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LudoRules = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const TRACK_LENGTH = 52;
  const GOAL = 57;
  const START_INDEX = { red: 0, blue: 13, yellow: 26, green: 39 };
  const SAFE_SQUARES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

  function absOf(color, pos) {
    return (START_INDEX[color] + pos) % TRACK_LENGTH;
  }

  /** Anzahl aller Figuren (aller Farben) auf einem absoluten Rundkursfeld. */
  function countOnTrack(players, abs) {
    let count = 0;
    for (const q of players)
      for (const x of q.pieces)
        if (x >= 0 && x < TRACK_LENGTH && absOf(q.color, x) === abs) count++;
    return count;
  }

  /** Prüft, ob Figur i von Spieler p mit Augenzahl d ziehen darf. */
  function legal(players, p, i, d) {
    const pos = p.pieces[i];
    if (pos === GOAL) return false;
    if (pos === -1) {
      // Eine 6 bringt die Figur ins Spiel – außer das Startfeld ist durch eine Blockade gesperrt.
      return d === 6 && countOnTrack(players, START_INDEX[p.color]) < 2;
    }
    if (pos + d > GOAL) return false; // ins Ziel muss exakt gewürfelt werden
    // Doppelfiguren bilden eine Blockade: weder betreten noch überspringen.
    for (let step = 1; step <= d; step++) {
      const progress = pos + step;
      if (progress >= TRACK_LENGTH) break; // eigener Zielweg ist separat
      if (countOnTrack(players, absOf(p.color, progress)) >= 2) return false;
    }
    return true;
  }

  function validMoves(players, turn, d) {
    const p = players[turn];
    if (!p || !d) return [];
    return p.pieces.map((_, i) => i).filter((i) => legal(players, p, i, d));
  }

  /** Führt einen (zuvor geprüften) Zug aus. Mutiert players. */
  function applyMove(players, turn, i, d) {
    const p = players[turn];
    const pos = p.pieces[i];
    const from = pos;
    p.pieces[i] = pos === -1 ? 0 : pos + d;
    const to = p.pieces[i];
    let captured = 0;
    if (to < TRACK_LENGTH) {
      const abs = absOf(p.color, to);
      if (!SAFE_SQUARES.has(abs)) {
        players.forEach((q) => {
          if (q === p) return;
          q.pieces.forEach((x, j) => {
            if (x >= 0 && x < TRACK_LENGTH && absOf(q.color, x) === abs) {
              q.pieces[j] = -1;
              captured++;
            }
          });
        });
      }
    }
    const reachedGoal = to === GOAL;
    const won = p.pieces.every((x) => x === GOAL);
    const bonus = !won && (d === 6 || captured > 0 || reachedGoal);
    return { from, to, captured, reachedGoal, won, bonus };
  }

  return { TRACK_LENGTH, GOAL, START_INDEX, SAFE_SQUARES, absOf, countOnTrack, legal, validMoves, applyMove };
});