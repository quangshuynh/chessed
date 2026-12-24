import { describe, expect, it } from "vitest";

import { playLine } from "./line";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const labels = (fen: string, moves: string) =>
  playLine(fen, moves.split(" ")).map(({ label }) => label);

describe("playing out a line", () => {
  it("numbers moves the way a scoresheet does", () => {
    expect(labels(START, "e2e4 e7e5 g1f3")).toEqual(["1. e4", "e5", "2. Nf3"]);
  });

  it("starts from Black and from any move number", () => {
    const fen = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 41";
    expect(labels(fen, "e8d7 e2e4 d7d6")).toEqual([
      "41... Kd7",
      "42. e4",
      "Kd6",
    ]);
  });

  it("keeps the position after every move", () => {
    const line = playLine(START, ["e2e4", "e7e5"]);
    expect(line[0].fen).toBe(
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    );
    expect(line[1]).toMatchObject({ from: "e7", to: "e5", uci: "e7e5" });
  });

  it("stops at a move the position does not allow", () => {
    expect(labels(START, "e2e4 e2e4 e7e5")).toEqual(["1. e4"]);
    expect(labels(START, "nonsense")).toEqual([]);
  });

  it("ends with the game", () => {
    expect(labels(START, "f2f3 e7e5 g2g4 d8h4 a2a3")).toEqual([
      "1. f3",
      "e5",
      "2. g4",
      "Qh4#",
    ]);
  });
});
