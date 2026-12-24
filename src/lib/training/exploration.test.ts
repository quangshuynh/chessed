import { describe, expect, it } from "vitest";

import {
  explorationFen,
  explorationMoves,
  exploreLines,
  playMove,
  showLine,
  stepAlong,
} from "./exploration";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const lines = {
  best: ["e2e4", "e7e5", "g1f3"],
  game: ["g2g4", "d7d5"],
};
const start = () => exploreLines(START, lines, { line: "best", index: 0 });
const path = (state: ReturnType<typeof start>) =>
  explorationMoves(state).map(({ san }) => san);

describe("exploring from a practice position", () => {
  it("steps through a line and stops at both ends", () => {
    let state = stepAlong(start(), -1);
    expect(explorationFen(state)).toBe(START);
    state = stepAlong(stepAlong(state, 1), 1);
    expect(state.index).toBe(2);
    expect(explorationFen(state)).toContain("4p3/4P3");
    expect(stepAlong(stepAlong(state, 1), 1).index).toBe(3);
  });

  it("jumps to any move of any line", () => {
    const state = showLine(start(), "game", 2);
    expect(state.line).toBe("game");
    expect(explorationFen(state)).toContain("3p4/6P1");
    expect(showLine(state, "game", 99).index).toBe(2);
  });

  it("follows a line when its own next move is played", () => {
    const state = playMove(start(), "e2e4");
    expect(state).toMatchObject({ line: "best", index: 1 });
    expect(state.lines.own).toBeUndefined();
  });

  it("branches into the player's own line at any other move", () => {
    const branched = playMove(stepAlong(start(), 1), "c7c5");
    expect(branched).toMatchObject({ line: "own", index: 2 });
    expect(path(branched)).toEqual(["e4", "c5"]);
    const longer = playMove(branched, "g1f3");
    expect(path(longer)).toEqual(["e4", "c5", "Nf3"]);
    // Going back and choosing differently replaces what came after.
    const revised = playMove(stepAlong(longer, -1), "b1c3");
    expect(path(revised)).toEqual(["e4", "c5", "Nc3"]);
    // The prepared lines are never changed.
    expect(revised.lines.best).toEqual(lines.best);
  });

  it("ignores moves the position does not allow", () => {
    const state = start();
    expect(playMove(state, "e2e5")).toBe(state);
  });
});
