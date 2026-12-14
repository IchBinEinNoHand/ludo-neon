// Deterministic checks against the same engine used by the game UI.
const assert = require("node:assert/strict");
const Rules = require("./rules.js");

let checks = 0;
function test(name, fn) {
  fn();
  checks++;
  console.log(`✓ ${name}`);
}
function game(...players) { return players.map(([color, ...pieces]) => ({ color, pieces })); }
function p(color, pieces = [-1, -1, -1, -1]) { return { color, pieces }; }

test("only two or four players and opposite colors for two players", () => {
  assert.deepEqual(Rules.colorsForPlayerCount(2), ["yellow", "green"]);
  assert.deepEqual(Rules.colorsForPlayerCount(4), ["yellow", "red", "green", "blue"]);
  assert.throws(() => Rules.colorsForPlayerCount(3), RangeError);
});

test("a six starts a piece and other rolls do not", () => {
  const players = [p("yellow"), p("green")];
  assert.deepEqual(Rules.validMoves(players, 0, 5), []);
  assert.deepEqual(Rules.validMoves(players, 0, 6), [0, 1, 2, 3]);
  assert.equal(Rules.applyMove(players, 0, 0, 6).to, 0);
});

test("the starting square cannot be entered when two pieces blockade it", () => {
  const players = [p("yellow"), p("red", [39, 39, -1, -1])];
  assert.equal(Rules.legal(players, 0, 0, 6), false);
});

test("a blockade cannot be crossed or entered", () => {
  const players = [p("yellow", [0, -1, -1, -1]), p("red", [40, 40, -1, -1])];
  assert.equal(Rules.legal(players, 0, 0, 2), false);
  players[1].pieces = [41, 41, -1, -1];
  assert.equal(Rules.legal(players, 0, 0, 2), false);
});

test("a clear path remains legal", () => {
  const players = [p("yellow", [0, -1, -1, -1]), p("red")];
  assert.deepEqual(Rules.validMoves(players, 0, 2), [0]);
});

test("the goal requires an exact roll", () => {
  const players = [p("yellow", [56, -1, -1, -1]), p("green")];
  assert.equal(Rules.legal(players, 0, 0, 1), true);
  assert.equal(Rules.legal(players, 0, 0, 2), false);
  assert.equal(Rules.applyMove(players, 0, 0, 1).won, false);
});

test("a player wins after bringing all four pieces home", () => {
  const players = [p("yellow", [57, 57, 57, 56]), p("green")];
  const result = Rules.applyMove(players, 0, 3, 1);
  assert.equal(result.to, 57);
  assert.equal(result.won, true);
  assert.equal(result.bonus, false);
});

test("an opponent on an unprotected square is sent home", () => {
  const players = [p("yellow", [0, -1, -1, -1]), p("red", [40, -1, -1, -1])];
  const result = Rules.applyMove(players, 0, 0, 1);
  assert.equal(result.captured, 1);
  assert.equal(result.bonus, true);
  assert.equal(players[1].pieces[0], -1);
});

test("an opponent on a safe star square is not captured", () => {
  const players = [p("yellow", [7, -1, -1, -1]), p("red", [47, -1, -1, -1])];
  const result = Rules.applyMove(players, 0, 0, 1);
  assert.equal(result.to, 8);
  assert.equal(result.captured, 0);
  assert.equal(players[1].pieces[0], 47);
});

test("start squares are safe from capture", () => {
  const players = [p("yellow", [0, -1, -1, -1]), p("red", [38, -1, -1, -1])];
  const result = Rules.applyMove(players, 1, 0, 1);
  assert.equal(result.to, 39);
  assert.equal(result.captured, 0);
  assert.equal(players[0].pieces[0], 0);
});

test("a six earns another roll", () => {
  const players = [p("yellow"), p("green")];
  assert.equal(Rules.applyMove(players, 0, 0, 6).bonus, true);
});

test("the third consecutive six forfeits the turn", () => {
  assert.deepEqual(Rules.resolveSixStreak(0, 6), { sixCount: 1, forfeitsTurn: false });
  assert.deepEqual(Rules.resolveSixStreak(1, 6), { sixCount: 2, forfeitsTurn: false });
  assert.deepEqual(Rules.resolveSixStreak(2, 6), { sixCount: 0, forfeitsTurn: true });
  assert.deepEqual(Rules.resolveSixStreak(2, 4), { sixCount: 0, forfeitsTurn: false });
});

test("turn order wraps for both supported player counts", () => {
  assert.equal(Rules.nextTurn(1, 2), 0);
  assert.equal(Rules.nextTurn(3, 4), 0);
  assert.throws(() => Rules.nextTurn(0, 3), RangeError);
});

test("finished pieces and invalid rolls cannot move", () => {
  const players = [p("yellow", [57, 0, -1, -1]), p("green")];
  assert.equal(Rules.legal(players, 0, 0, 6), false);
  assert.deepEqual(Rules.validMoves(players, 0, 0), []);
  assert.throws(() => Rules.applyMove(players, 0, 0, 6), /nicht erlaubt/);
});

console.log(`BEYER LUDO Regeltests: ${checks} Prüfungen erfolgreich.`);

test("the 15x15 board has 52 unique track cells and four six-cell home lanes", () => {
  const { TRACK_PATH, HOME_LANES, HOME_SLOTS, START_INDEX, SAFE_SQUARES, STAR_SQUARES } = Rules;
  assert.equal(TRACK_PATH.length, 52);
  assert.equal(new Set(TRACK_PATH.map(([r,c]) => r + "-" + c)).size, 52);
  for (const [r,c] of TRACK_PATH) {
    assert.ok(Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < 15 && c >= 0 && c < 15);
  }
  for (const color of Rules.COLORS) {
    assert.equal(HOME_LANES[color].length, 6);
    assert.equal(HOME_SLOTS[color].length, 4);
    assert.equal(TRACK_PATH[START_INDEX[color]].length, 2);
    for (const [r,c] of [...HOME_LANES[color], ...HOME_SLOTS[color]]) {
      assert.ok(r >= 0 && r < 15 && c >= 0 && c < 15);
    }
  }
  assert.deepEqual([...STAR_SQUARES], [8, 21, 34, 47]);
  assert.deepEqual([...SAFE_SQUARES].sort((a,b) => a-b), [0, 8, 13, 21, 26, 34, 39, 47]);
});

test("classic board geometry maps all four starts and home lanes to their matching corners", () => {
  const { TRACK_PATH, HOME_LANES, HOME_SLOTS, START_INDEX } = Rules;
  const expectedStarts = {
    yellow: [6, 1], red: [1, 8], green: [8, 13], blue: [13, 6],
  };
  const expectedLaneEnds = {
    yellow: [7, 6], red: [6, 7], green: [7, 8], blue: [8, 7],
  };
  const expectedYards = {
    yellow: [[1,1],[1,3],[3,1],[3,3]],
    red: [[1,11],[1,13],[3,11],[3,13]],
    green: [[9,11],[9,13],[11,11],[11,13]],
    blue: [[9,1],[9,3],[11,1],[11,3]],
  };
  for (const color of Rules.COLORS) {
    assert.deepEqual(TRACK_PATH[START_INDEX[color]], expectedStarts[color], color + " start");
    assert.deepEqual(HOME_LANES[color].at(-1), expectedLaneEnds[color], color + " home lane endpoint");
    assert.deepEqual(HOME_SLOTS[color], expectedYards[color], color + " yard");
  }
  assert.deepEqual(TRACK_PATH[0], [6,1]);
  assert.deepEqual(TRACK_PATH[13], [1,8]);
  assert.deepEqual(TRACK_PATH[26], [8,13]);
  assert.deepEqual(TRACK_PATH[39], [13,6]);
});
