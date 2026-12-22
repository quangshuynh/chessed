import { describe, expect, it } from "vitest";

import {
  describePosition,
  describeSquares,
  pieceNameAt,
} from "./describe-position";

describe("a position in words", () => {
  it("lists both sides from the king down", () => {
    expect(describePosition("6k1/5ppp/8/8/8/8/PP6/R3R1K1 w - - 0 1")).toBe(
      "White: king g1, rooks a1 and e1, pawns a2 and b2. Black: king g8, pawns f7, g7, and h7. White to move.",
    );
  });

  it("names Black to move", () => {
    expect(describePosition("4k3/8/8/8/8/8/8/4K3 b - - 0 1")).toBe(
      "White: king e1. Black: king e8. Black to move.",
    );
  });

  it("stays silent about a position it cannot read", () => {
    expect(describePosition("nonsense")).toBe("");
  });

  it("names the piece on one square", () => {
    const fen = "4k3/8/8/8/8/8/8/4K2R w K - 0 1";
    expect(pieceNameAt(fen, "h1")).toBe("rook");
    expect(pieceNameAt(fen, "a1")).toBeNull();
    expect(pieceNameAt("nonsense", "h1")).toBeNull();
  });

  it("describes every square", () => {
    const squares = describeSquares("4k3/8/8/8/8/8/8/4K2R w K - 0 1");
    expect(squares.size).toBe(64);
    expect(squares.get("h1")).toBe("h1, white rook");
    expect(squares.get("e8")).toBe("e8, black king");
    expect(squares.get("d4")).toBe("d4, empty");
  });
});
