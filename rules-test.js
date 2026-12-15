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

test("the 15x15 board has 52 unique track cells and four five-cell home lanes", () => {
  const { TRACK_PATH, HOME_LANES, HOME_SLOTS, CENTER_GOAL_SLOTS, START_INDEX, SAFE_SQUARES, STAR_SQUARES } = Rules;
  assert.equal(TRACK_PATH.length, 52);
  assert.equal(new Set(TRACK_PATH.map(([r,c]) => r + "-" + c)).size, 52);
  for (const [r,c] of TRACK_PATH) {
    assert.ok(Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < 15 && c >= 0 && c < 15);
  }
  const diagonalTurns = [];
  for (let i = 0; i < TRACK_PATH.length; i++) {
    const [r1,c1] = TRACK_PATH[i];
    const [r2,c2] = TRACK_PATH[(i + 1) % TRACK_PATH.length];
    const rowStep = Math.abs(r1-r2), columnStep = Math.abs(c1-c2);
    if (rowStep === 1 && columnStep === 1) diagonalTurns.push(i);
    else assert.equal(rowStep + columnStep, 1, `track cells ${i} and ${(i + 1) % TRACK_PATH.length} are adjacent`);
  }
  assert.deepEqual(diagonalTurns, [4, 17, 30, 43], "only the four classic corner turns are diagonal");
  const expectedLanes = {
    yellow: [[7,1],[7,2],[7,3],[7,4],[7,5]],
    red: [[1,7],[2,7],[3,7],[4,7],[5,7]],
    green: [[7,13],[7,12],[7,11],[7,10],[7,9]],
    blue: [[13,7],[12,7],[11,7],[10,7],[9,7]],
  };
  for (const color of Rules.COLORS) {
    assert.equal(HOME_LANES[color].length, 5);
    assert.deepEqual(HOME_LANES[color], expectedLanes[color], color + " five-cell home lane");
    assert.equal(HOME_SLOTS[color].length, 4);
    assert.equal(TRACK_PATH[START_INDEX[color]].length, 2);
    for (const [r,c] of [...HOME_LANES[color], ...HOME_SLOTS[color], CENTER_GOAL_SLOTS[color]]) {
      assert.ok(r >= 0 && r < 15 && c >= 0 && c < 15);
    }
    assert.ok(!HOME_LANES[color].some(([r,c]) => r >= 6 && r <= 8 && c >= 6 && c <= 8), color + " lane stays outside center");
  }
  assert.deepEqual(CENTER_GOAL_SLOTS, { yellow: [7,6], red: [6,7], green: [7,8], blue: [8,7] });
  assert.deepEqual([...STAR_SQUARES], [8, 21, 34, 47]);
  assert.deepEqual([...SAFE_SQUARES].sort((a,b) => a-b), [0, 8, 13, 21, 26, 34, 39, 47]);

  const trackCells = new Set(TRACK_PATH.map(([r,c]) => r + "-" + c));
  const laneCells = new Set(Object.values(HOME_LANES).flat().map(([r,c]) => r + "-" + c));
  const centerCells = new Set(Array.from({ length: 3 }, (_, r) => Array.from({ length: 3 }, (_, c) => (r + 6) + "-" + (c + 6))).flat());
  const crossCells = new Set(Array.from({ length: 15 }, (_, r) => Array.from({ length: 15 }, (_, c) => ({r,c})))
    .flat().filter(({r,c}) => (r >= 6 && r <= 8) || (c >= 6 && c <= 8)).map(({r,c}) => r + "-" + c));
  const coveredCells = new Set([...trackCells, ...laneCells, ...centerCells]);
  assert.equal(coveredCells.size, 81, "track, home lanes, and center do not overlap");
  assert.deepEqual([...coveredCells].sort(), [...crossCells].sort(), "all 81 cross cells are assigned");
});

test("classic board geometry maps all four starts and home lanes to their matching corners", () => {
  const { TRACK_PATH, HOME_LANES, HOME_SLOTS, START_INDEX } = Rules;
  assert.deepEqual(START_INDEX, { yellow: 0, red: 13, green: 26, blue: 39 });
  const expectedStarts = {
    yellow: [6, 1], red: [1, 8], green: [8, 13], blue: [13, 6],
  };
  const expectedLaneEnds = {
    yellow: [7, 5], red: [5, 7], green: [7, 9], blue: [9, 7],
  };
  const expectedYards = {
    yellow: [[2,2],[2,4],[4,2],[4,4]],
    red: [[2,11],[2,13],[4,11],[4,13]],
    green: [[11,11],[11,13],[13,11],[13,13]],
    blue: [[11,2],[11,4],[13,2],[13,4]],
  };
  for (const color of Rules.COLORS) {
    assert.deepEqual(TRACK_PATH[START_INDEX[color]], expectedStarts[color], color + " start");
    assert.deepEqual(HOME_LANES[color].at(-1), expectedLaneEnds[color], color + " home lane endpoint");
    assert.deepEqual(HOME_SLOTS[color], expectedYards[color], color + " yard");

    const predecessor = TRACK_PATH[(START_INDEX[color] + Rules.TRACK_LENGTH - 1) % Rules.TRACK_LENGTH];
    const laneEntry = HOME_LANES[color][0];
    assert.deepEqual(
      [Math.abs(predecessor[0] - laneEntry[0]), Math.abs(predecessor[1] - laneEntry[1])],
      [1, 1],
      color + " completes its lap directly into its own lane",
    );

    const laneEnd = HOME_LANES[color].at(-1);
    const goal = Rules.CENTER_GOAL_SLOTS[color];
    assert.equal(
      Math.abs(laneEnd[0] - goal[0]) + Math.abs(laneEnd[1] - goal[1]),
      1,
      color + " lane ends beside its matching center wedge",
    );
  }
  assert.deepEqual(TRACK_PATH[0], [6,1]);
  assert.deepEqual(TRACK_PATH[13], [1,8]);
  assert.deepEqual(TRACK_PATH[26], [8,13]);
  assert.deepEqual(TRACK_PATH[39], [13,6]);
});

test("the center goal faces each matching home lane", () => {
  assert.deepEqual(Rules.CENTER_TRIANGLES, {
    yellow: [[0,0],[0,100],[50,50]],
    red: [[0,0],[100,0],[50,50]],
    green: [[100,0],[100,100],[50,50]],
    blue: [[0,100],[100,100],[50,50]],
  });
  assert.deepEqual(Rules.CENTER_GOAL_SLOTS, {
    yellow: [7,6], red: [6,7], green: [7,8], blue: [8,7],
  });
});

test("pieces follow the matching lane and finish inside their center triangle", () => {
  for (const color of Rules.COLORS) {
    assert.deepEqual(Rules.boardCoordinate(color, -1, 0), Rules.HOME_SLOTS[color][0], color + " yard slot");
    assert.deepEqual(Rules.boardCoordinate(color, 0), Rules.TRACK_PATH[Rules.START_INDEX[color]], color + " start");
    assert.deepEqual(Rules.boardCoordinate(color, 52), Rules.HOME_LANES[color][0], color + " lane entry");
    assert.deepEqual(Rules.boardCoordinate(color, 56), Rules.HOME_LANES[color][4], color + " final lane field");
    assert.deepEqual(Rules.boardCoordinate(color, 57), Rules.CENTER_GOAL_SLOTS[color], color + " center triangle");
    assert.equal(Rules.boardCoordinate(color, 58), null, color + " invalid position");
  }
});

console.log(`BEYER LUDO Regeltests: ${checks} Prüfungen erfolgreich.`);
