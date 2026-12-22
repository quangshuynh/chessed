import { Chess } from "chess.js";

import { terminalStateOf } from "@/lib/chess/terminal";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type {
  AnalysisLimit,
  EngineAnalyzer,
  GamePositionAnalysis,
} from "@/lib/review/interfaces";

export interface GameAnalysisProgress {
  phase: "analysis" | "enrichment" | "confirmation";
  completedPositions: number;
  totalPositions: number;
}

/**
 * Only a game's last position can end it. A repetition or fifty-move draw that
 * nobody claimed is an ordinary position whenever play went on.
 */
function terminalPosition(
  game: ParsedReviewGame,
  positionIndex: number,
): GamePositionAnalysis | null {
  if (positionIndex < game.moves.length) return null;
  const fen = game.positions[positionIndex];
  const state = terminalStateOf(fen, game.positions.slice(0, positionIndex));
  return (
    state && {
      status: "terminal",
      positionIndex,
      followingMovePly: null,
      fen: new Chess(fen).fen(),
      ...state,
    }
  );
}

/** Serial by design: one engine instance analyzes every reconstructed position. */
export async function analyzeGamePositions(input: {
  game: ParsedReviewGame;
  analyzer: EngineAnalyzer;
  limit?: AnalysisLimit;
  signal?: AbortSignal;
  onProgress?: (progress: GameAnalysisProgress) => void;
}): Promise<GamePositionAnalysis[]> {
  const results: GamePositionAnalysis[] = [];
  const reportProgress = () =>
    input.onProgress?.({
      phase: "analysis",
      completedPositions: results.length,
      totalPositions: input.game.positions.length,
    });
  reportProgress();
  for (
    let positionIndex = 0;
    positionIndex < input.game.positions.length;
    positionIndex += 1
  ) {
    input.signal?.throwIfAborted();
    const terminal = terminalPosition(input.game, positionIndex);
    if (terminal) {
      results.push(terminal);
      reportProgress();
      continue;
    }
    const analysis = await input.analyzer.analyzePosition({
      fen: input.game.positions[positionIndex],
      limit: input.limit,
      signal: input.signal,
    });
    input.signal?.throwIfAborted();
    results.push({
      status: "analyzed",
      positionIndex,
      followingMovePly: input.game.moves[positionIndex]?.ply ?? null,
      analysis,
    });
    reportProgress();
  }
  return results;
}
