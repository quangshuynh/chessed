import { Chess } from "chess.js";

import {
  ENGINE_BUILD,
  REVIEW_SEARCH_PLAN,
} from "@/lib/analysis/engine-profile";
import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import { terminalStateOf } from "@/lib/chess/terminal";
import type { ParsedReviewGame } from "@/lib/chess/types";
import {
  buildWholeGameReview,
  type WholeGameReview,
} from "@/lib/review/game-review";
import type {
  EngineCandidate,
  EngineEvaluation,
  GamePositionAnalysis,
  GreatConfirmation,
} from "@/lib/review/interfaces";

/** White-relative centipawns, exactly like the engine adapter reports them. */
export const cp = (value: number): EngineEvaluation => ({
  kind: "centipawns",
  perspective: "white",
  value,
});

/** White-relative mate distance: negative means White is being mated. */
export const mate = (moves: number): EngineEvaluation => ({
  kind: "mate",
  perspective: "white",
  moves,
});

/** Converts readable SAN such as `"Qh5 Nf6 Qxf7#"` into a legal UCI line. */
export function uciLine(fen: string, sanMoves: string): string[] {
  const chess = new Chess(fen);
  return sanMoves
    .split(" ")
    .filter(Boolean)
    .map((san) => {
      const move = chess.move(san);
      return `${move.from}${move.to}${move.promotion ?? ""}`;
    });
}

/** One ranked engine line: its evaluation and SAN continuation. */
export type ScriptedLine = readonly [EngineEvaluation, string];

/**
 * Engine evidence for one position. A bare evaluation means the engine agreed
 * with the move that was played; otherwise list its ranked lines, best first.
 */
export type ScriptedPosition = EngineEvaluation | readonly ScriptedLine[];

function isEvaluation(value: ScriptedPosition): value is EngineEvaluation {
  return "kind" in value;
}

function scriptedPosition(
  game: ParsedReviewGame,
  positionIndex: number,
  script: ScriptedPosition,
): GamePositionAnalysis {
  const fen = game.positions[positionIndex];
  const played = game.moves[positionIndex];
  const candidates: EngineCandidate[] | undefined = isEvaluation(script)
    ? undefined
    : script.map(([evaluation, line], index) => {
        const principalVariationUci = uciLine(fen, line);
        return {
          rank: index + 1,
          moveUci: principalVariationUci[0],
          evaluation,
          principalVariationUci,
        };
      });
  const line =
    candidates?.[0].principalVariationUci ?? (played ? [played.uci] : []);
  return {
    status: "analyzed",
    positionIndex,
    followingMovePly: played?.ply ?? null,
    analysis: {
      fen,
      evaluation: isEvaluation(script) ? script : script[0][0],
      bestMoveUci: line[0] ?? null,
      principalVariationUci: line,
      candidates,
      limit: {
        requested: { kind: "depth", value: REVIEW_SEARCH_PLAN.baseline.depth },
        achievedDepth: REVIEW_SEARCH_PLAN.baseline.depth,
      },
      engine: { name: ENGINE_BUILD.name, version: ENGINE_BUILD.version },
    },
  };
}

export interface ScriptedReview {
  game: ParsedReviewGame;
  positions: GamePositionAnalysis[];
  review: WholeGameReview;
}

/**
 * Builds a complete review from hand-written engine evidence through the real
 * review pipeline. Give one entry per position; a final position that ends the
 * game by the rules takes no entry.
 */
export function scriptedReview(
  pgn: string,
  script: readonly ScriptedPosition[],
): ScriptedReview {
  const game = parsePgnToReviewGame(pgn);
  const positions = game.positions.map((fen, index): GamePositionAnalysis => {
    const terminal =
      index === game.moves.length
        ? terminalStateOf(fen, game.positions.slice(0, index))
        : null;
    if (terminal) {
      return {
        status: "terminal",
        positionIndex: index,
        followingMovePly: null,
        fen: new Chess(fen).fen(),
        ...terminal,
      };
    }
    const entry = script[index];
    if (!entry) throw new Error(`Position ${index} has no scripted evidence.`);
    return scriptedPosition(game, index, entry);
  });
  return { game, positions, review: buildWholeGameReview({ game, positions }) };
}

export const FAILED_CONFIRMATION: GreatConfirmation = {
  status: "unavailable",
  purpose: "great-boundary",
  requested: { kind: "depth", value: REVIEW_SEARCH_PLAN.confirmation.depth },
  reason: "EngineAnalysisError",
};

/** The same review after the engine failed to double-check its first move. */
export function withFailedConfirmation(
  review: WholeGameReview,
): WholeGameReview {
  const { startingPosition } = review;
  if (startingPosition?.status !== "analyzed") {
    throw new Error("The first position needs engine evidence.");
  }
  const analysis = {
    ...startingPosition.analysis,
    greatConfirmation: FAILED_CONFIRMATION,
  };
  return {
    ...review,
    startingPosition: { ...startingPosition, analysis },
    moves: review.moves.map((move, index) =>
      index === 0 ? { ...move, analysisBefore: analysis } : move,
    ),
  };
}
