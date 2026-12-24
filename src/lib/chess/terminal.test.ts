import { describe, expect, it } from "vitest";

import { parsePgnToReviewGame } from "./pgn";
import { terminalStateOf } from "./terminal";

const finalState = (pgn: string) => {
  const { positions } = parsePgnToReviewGame(pgn);
  return terminalStateOf(
    positions[positions.length - 1],
    positions.slice(0, -1),
  );
};

describe("terminal positions", () => {
  it("names the winner of a checkmate for either side", () => {
    expect(finalState("1. f3 e5 2. g4 Qh4#")).toEqual({
      reason: "checkmate",
      winner: "black",
    });
    expect(finalState("1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#")).toEqual({
      reason: "checkmate",
      winner: "white",
    });
  });

  it.each([
    ["stalemate", "7k/5K2/6Q1/8/8/8/8/8 b - - 0 1"],
    ["insufficient-material", "7k/8/8/8/8/8/5K2/8 w - - 0 1"],
    ["fifty-move-rule", "7k/8/8/8/8/8/R4K2/8 w - - 100 90"],
  ])("recognizes %s as a draw", (reason, fen) => {
    expect(terminalStateOf(fen, [])).toEqual({ reason, winner: null });
  });

  it("prefers checkmate over the fifty-move counter", () => {
    expect(terminalStateOf("R6k/6pp/8/8/8/8/5K2/8 b - - 100 90", [])).toEqual({
      reason: "checkmate",
      winner: "white",
    });
  });

  it("needs the game's history to see a third repetition", () => {
    const shuffle = "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8";
    expect(finalState(shuffle)).toEqual({
      reason: "threefold-repetition",
      winner: null,
    });
    const { positions } = parsePgnToReviewGame(shuffle);
    expect(terminalStateOf(positions.at(-1)!, [])).toBeNull();
  });

  it("does not count a position whose castling rights differ", () => {
    // The rooks have moved, so the later positions only look the same.
    const pgn = "1. a4 a5 2. Ra2 Ra7 3. Ra1 Ra8 4. Ra2 Ra7 5. Ra1 Ra8";
    const { positions } = parsePgnToReviewGame(pgn);
    expect(
      terminalStateOf(positions.at(-1)!, positions.slice(0, -1)),
    ).toBeNull();
  });

  it("returns null while the game goes on", () => {
    expect(finalState("1. e4 e5")).toBeNull();
  });
});
