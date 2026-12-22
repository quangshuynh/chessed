import { describe, expect, it } from "vitest";

import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import type { ParsedReviewGame } from "@/lib/chess/types";

import { buildWholeGameReview } from "./game-review";
import type {
  EngineEvaluation,
  GamePositionAnalysis,
  TerminalReason,
} from "./interfaces";
import { extractPositionEvidence } from "./position-evidence";

function analyzed(
  game: ParsedReviewGame,
  positionIndex: number,
  evaluation: EngineEvaluation,
): GamePositionAnalysis {
  return {
    status: "analyzed",
    positionIndex,
    followingMovePly: game.moves[positionIndex]?.ply ?? null,
    analysis: {
      fen: game.positions[positionIndex],
      evaluation,
      bestMoveUci: game.moves[positionIndex]?.uci ?? null,
      principalVariationUci: game.moves
        .slice(positionIndex, positionIndex + 1)
        .map((move) => move.uci),
      limit: { requested: { kind: "depth", value: 12 }, achievedDepth: 12 },
      engine: { name: "Stockfish 18 Lite WASM", version: "18" },
    },
  };
}

const cp = (value: number): EngineEvaluation => ({
  kind: "centipawns",
  perspective: "white",
  value,
});

function withFinal(
  game: ParsedReviewGame,
  reason: TerminalReason,
  winner: "white" | "black" | null,
): GamePositionAnalysis[] {
  const last = game.positions.length - 1;
  return [
    ...game.positions
      .slice(0, last)
      .map((_fen, index) => analyzed(game, index, cp(index * 10))),
    {
      status: "terminal",
      positionIndex: last,
      followingMovePly: null,
      fen: game.positions[last],
      reason,
      winner,
    },
  ];
}

describe("position evidence extraction", () => {
  it("recovers exactly the engine observations a review was built from", () => {
    const game = parsePgnToReviewGame("1. e4 e5 2. Nf3 Nc6");
    const positions = game.positions.map((_fen, index) =>
      analyzed(
        game,
        index,
        index === 4
          ? { kind: "mate", perspective: "white", moves: -3 }
          : cp(index * 7 - 10),
      ),
    );
    const review = buildWholeGameReview({ game, positions });
    expect(extractPositionEvidence(review)).toEqual(positions);
  });

  it.each<[string, string, TerminalReason, "white" | "black" | null]>([
    [
      "White's checkmate",
      "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#",
      "checkmate",
      "white",
    ],
    ["Black's checkmate", "1. f3 e5 2. g4 Qh4#", "checkmate", "black"],
    [
      "a stalemate",
      `[SetUp "1"]\n[FEN "7k/5Q2/8/8/8/8/8/K7 w - - 0 1"]\n\n1. Kb2 *`,
      "stalemate",
      null,
    ],
  ])("recovers %s with its winner", (_name, pgn, reason, winner) => {
    const game = parsePgnToReviewGame(pgn);
    const positions = withFinal(game, reason, winner);
    const review = buildWholeGameReview({ game, positions });
    const extracted = extractPositionEvidence(review);
    expect(extracted).toEqual(positions);
    // Derived results must be reproducible from the raw evidence alone.
    expect(buildWholeGameReview({ game, positions: extracted })).toEqual(
      review,
    );
  });

  it("recovers a game without moves", () => {
    const game = parsePgnToReviewGame("*");
    const positions = [analyzed(game, 0, cp(20))];
    const review = buildWholeGameReview({ game, positions });
    expect(extractPositionEvidence(review)).toEqual(positions);
  });

  it("reports missing evidence as gaps instead of hiding it", () => {
    const game = parsePgnToReviewGame("1. e4 e5");
    const positions = [
      analyzed(game, 0, cp(20)),
      null,
      analyzed(game, 2, cp(30)),
    ];
    const review = buildWholeGameReview({ game, positions });
    expect(extractPositionEvidence(review)).toEqual(positions);
  });
});
