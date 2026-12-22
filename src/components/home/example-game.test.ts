import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";

import { parsePgnToReviewGame } from "@/lib/chess/pgn";

import { EXAMPLE_GAME } from "./example-game";

/** Paul Morphy against Duke Karl and Count Isouard, Paris 1858. */
const OPERA_GAME = `1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6
7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8
13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

const after = (fen: string, ...moves: string[]) => {
  const game = new Chess(fen);
  for (const move of moves) game.move(move);
  return game;
};
const mates = (game: Chess) => game.moves().filter((san) => san.endsWith("#"));

describe("the example on the home page", () => {
  const { fen, lastMove, solution } = EXAMPLE_GAME;

  it("is the position from the historical game", () => {
    const { moves, positions } = parsePgnToReviewGame(OPERA_GAME);
    expect(fen).toBe(positions[30]);
    expect(lastMove).toEqual({ from: moves[29].from, to: moves[29].to });
    expect(solution).toEqual(moves.slice(30).map(({ uci }) => uci));
  });

  // The page tells people every other move is wrong, so that has to be true.
  it("has exactly one move that forces checkmate in two", () => {
    expect(mates(after(fen))).toEqual([]);
    const forcing = after(fen)
      .moves()
      .filter((first) =>
        after(fen, first)
          .moves()
          .every((reply) => mates(after(fen, first, reply)).length > 0),
      );
    expect(forcing).toEqual(["Qb8+"]);
  });

  it("leaves Black one answer and White one checkmate", () => {
    expect(after(fen, "Qb8+").moves()).toEqual(["Nxb8"]);
    expect(mates(after(fen, "Qb8+", "Nxb8"))).toEqual(["Rd8#"]);
  });
});
