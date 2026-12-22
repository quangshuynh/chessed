import type { ReviewMove, WholeGameReview } from "@/lib/review/game-review";
import type { GamePositionAnalysis } from "@/lib/review/interfaces";

function opponentOf(player: ReviewMove["player"]): ReviewMove["player"] {
  return player === "white" ? "black" : "white";
}

function positionAfter(
  move: ReviewMove,
  followingMovePly: number | null,
): GamePositionAnalysis | null {
  const positionIndex = move.ply;
  if (move.analysisAfter) {
    return {
      status: "analyzed",
      positionIndex,
      followingMovePly,
      analysis: move.analysisAfter,
    };
  }
  if (!move.terminalOutcome) return null;
  const { reason, result } = move.terminalOutcome;
  return {
    status: "terminal",
    positionIndex,
    followingMovePly: null,
    fen: move.fenAfter,
    reason,
    winner:
      result === "draw"
        ? null
        : result === "win"
          ? move.player
          : opponentOf(move.player),
  };
}

/**
 * The raw engine observations behind a review, separated from everything
 * Chessed derived from them.
 *
 * Feeding the result back to `buildWholeGameReview` reproduces the review, so
 * these observations are all that needs to be stored. Positions without
 * evidence stay visible as `null`.
 */
export function extractPositionEvidence(
  review: Pick<WholeGameReview, "startingPosition" | "moves">,
): (GamePositionAnalysis | null)[] {
  return [
    review.startingPosition,
    ...review.moves.map((move, index) =>
      positionAfter(move, review.moves[index + 1]?.ply ?? null),
    ),
  ];
}
