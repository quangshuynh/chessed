import { describe, expect, it } from "vitest";

import {
  applyUci,
  legalMovesBySquare,
  legalMovesFrom,
  parseMoveText,
  positionStatus,
  type BoardMove,
} from "./board-moves";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const targets = (moves: BoardMove[]) => moves.map(({ to }) => to).sort();

describe("moves offered on the board", () => {
  it("lists where a piece can go", () => {
    expect(targets(legalMovesFrom(START, "g1"))).toEqual(["f3", "h3"]);
    expect(legalMovesFrom(START, "g8")).toEqual([]);
    expect(legalMovesFrom(START, "e5")).toEqual([]);
  });

  it("castles on both sides by moving the king", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    const castles = legalMovesFrom(fen, "e1").filter(({ san }) =>
      san.startsWith("O"),
    );
    expect(castles.map(({ san, to, uci }) => [san, to, uci])).toEqual([
      ["O-O", "g1", "e1g1"],
      ["O-O-O", "c1", "e1c1"],
    ]);
  });

  it("does not castle through an attacked square", () => {
    const fen = "4k3/8/8/8/8/5r2/8/R3K2R w KQ - 0 1";
    expect(
      legalMovesFrom(fen, "e1")
        .map(({ san }) => san)
        .filter((san) => san.startsWith("O")),
    ).toEqual(["O-O-O"]);
  });

  it("captures en passant and removes the passed pawn", () => {
    const fen = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2";
    const capture = legalMovesFrom(fen, "e5").find(({ to }) => to === "d6");
    expect(capture).toMatchObject({ san: "exd6", captures: true });
    expect(capture!.fen).toBe("4k3/8/3P4/8/8/8/8/4K3 b - - 0 2");
  });

  it("offers four promotions to the same square", () => {
    const moves = legalMovesFrom("8/P3k3/8/8/8/8/8/4K3 w - - 0 1", "a7");
    expect(moves.map(({ promotion }) => promotion).sort()).toEqual([
      "b",
      "n",
      "q",
      "r",
    ]);
    expect(moves.every(({ to }) => to === "a8")).toBe(true);
  });

  it("groups all moves of a position by their starting square", () => {
    const moves = legalMovesBySquare(START);
    expect([...moves.keys()].sort()).toEqual(
      [..."abcdefgh".split("").map((file) => `${file}2`), "b1", "g1"].sort(),
    );
    expect(moves.get("g1")).toEqual(legalMovesFrom(START, "g1"));
    expect(legalMovesBySquare("not a position").size).toBe(0);
  });

  it("returns nothing for a position it cannot read", () => {
    expect(legalMovesFrom("not a position", "e2")).toEqual([]);
    expect(applyUci("not a position", "e2e4")).toBeNull();
  });
});

describe("playing one move", () => {
  it("applies legal moves only", () => {
    expect(applyUci(START, "e2e4")).toMatchObject({ san: "e4", uci: "e2e4" });
    expect(applyUci(START, "e2e5")).toBeNull();
    expect(applyUci(START, "e7e5")).toBeNull();
  });

  it("needs a promotion piece and accepts any of them", () => {
    const fen = "8/P3k3/8/8/8/8/8/4K3 w - - 0 1";
    expect(applyUci(fen, "a7a8")).toBeNull();
    expect(applyUci(fen, "a7a8n")?.san).toBe("a8=N");
  });
});

describe("typed moves", () => {
  it("reads standard notation, loosely written", () => {
    expect(parseMoveText(START, "Nf3")?.uci).toBe("g1f3");
    expect(parseMoveText(START, " e4 ")?.uci).toBe("e2e4");
    expect(parseMoveText(START, "e2e4")?.uci).toBe("e2e4");
    expect(parseMoveText(START, "e2-e4")?.uci).toBe("e2e4");
  });

  it("forgives missing check marks, capture signs, and zeros for castling", () => {
    expect(
      parseMoveText("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "0-0")?.san,
    ).toBe("O-O");
    expect(
      parseMoveText("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "o-o-o")?.san,
    ).toBe("O-O-O");
    expect(parseMoveText("4k3/8/8/8/8/8/3R4/3K4 w - - 0 1", "Re2")?.san).toBe(
      "Re2+",
    );
    expect(parseMoveText("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1", "ed5")?.san).toBe(
      "exd5",
    );
  });

  it.each(["4. Nxd4", "4.Nd4", "nxd4", "Nf3xd4", "nf3-d4", "Nfxd4", "N3d4"])(
    "reads a move the way people write it down: %s",
    (text) => {
      const fen =
        "r1bqkbnr/pppp1ppp/2n5/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4";
      expect(parseMoveText(fen, text)?.uci).toBe("f3d4");
    },
  );

  it("takes a small b for the pawn before it takes it for a bishop", () => {
    const both = "4k3/8/8/8/2p5/1P6/8/4KB2 w - - 0 1";
    expect(parseMoveText(both, "bxc4")?.uci).toBe("b3c4");
    expect(parseMoveText(both, "Bxc4")?.uci).toBe("f1c4");
    const bishopOnly = "4k3/8/8/8/2p5/8/8/4KB2 w - - 0 1";
    expect(parseMoveText(bishopOnly, "bxc4")?.uci).toBe("f1c4");
  });

  it("does not guess between two possible moves", () => {
    const fen = "4k3/8/8/8/8/4K3/8/R6R w - - 0 1";
    expect(parseMoveText(fen, "Re1")).toBeNull();
    expect(parseMoveText(fen, "Rhe1")?.uci).toBe("h1e1");
    const sameFile = "4k3/8/8/5N2/8/5N2/8/4K3 w - - 0 1";
    expect(parseMoveText(sameFile, "Nfd4")).toBeNull();
    expect(parseMoveText(sameFile, "N5d4")?.uci).toBe("f5d4");
  });

  it("asks for the piece when a promotion leaves it out", () => {
    const fen = "8/P3k3/8/8/8/8/8/4K3 w - - 0 1";
    expect(parseMoveText(fen, "a8")).toBeNull();
    expect(parseMoveText(fen, "a8q")?.san).toBe("a8=Q");
    expect(parseMoveText(fen, "a8=R")?.san).toBe("a8=R");
  });

  it.each(["", "   ", "Ke9", "hello", "<b>"])("rejects %j", (text) => {
    expect(parseMoveText(START, text)).toBeNull();
  });
});

describe("what the board should say about a position", () => {
  it("knows whose turn it is and whether the king is attacked", () => {
    expect(positionStatus(START)).toEqual({
      turn: "white",
      check: null,
      ended: null,
    });
    expect(positionStatus("4k3/8/8/8/8/8/4R3/3K4 b - - 0 1")).toEqual({
      turn: "black",
      check: "e8",
      ended: null,
    });
  });

  it("recognizes checkmate and stalemate", () => {
    expect(positionStatus("R3k3/7R/8/8/8/8/8/4K3 b - - 0 1")).toEqual({
      turn: "black",
      check: "e8",
      ended: "checkmate",
    });
    expect(positionStatus("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")).toEqual({
      turn: "black",
      check: null,
      ended: "stalemate",
    });
  });
});
