import { REVIEW_SEARCH_PLAN } from "@/lib/analysis/engine-profile";
import {
  analyzeGamePositions,
  type GameAnalysisProgress,
} from "@/lib/analysis/game";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type {
  AnalysisLimit,
  EngineAnalyzer,
  PositionAnalysis,
  PositionAnalysisRequest,
} from "@/lib/review/interfaces";
import {
  buildWholeGameReview,
  type WholeGameReview,
} from "@/lib/review/game-review";
import { needsGreatConfirmation } from "@/lib/review/special-classification";

function isAbort(error: unknown, signal?: AbortSignal): boolean {
  return (
    signal?.aborted === true ||
    (error instanceof DOMException && error.name === "AbortError")
  );
}

function errorReason(error: unknown): string {
  return error instanceof Error ? error.name : "analysis-error";
}

/** A failed engine is replaced for the next search, so ask once more. */
async function analyzeWithRetry(
  analyzer: EngineAnalyzer,
  request: PositionAnalysisRequest,
): Promise<PositionAnalysis> {
  try {
    return await analyzer.analyzePosition(request);
  } catch (error) {
    if (isAbort(error, request.signal)) throw error;
    return analyzer.analyzePosition(request);
  }
}

/** Analyze and review a complete parsed game. Analyzer ownership stays with the caller. */
export async function reviewGame(input: {
  game: ParsedReviewGame;
  analyzer: EngineAnalyzer;
  limit?: AnalysisLimit;
  signal?: AbortSignal;
  onProgress?: (progress: GameAnalysisProgress) => void;
}): Promise<WholeGameReview> {
  let completed = 0;
  let total = input.game.positions.length + 1;
  const report = (phase: GameAnalysisProgress["phase"]) =>
    input.onProgress?.({
      phase,
      completedPositions: completed,
      totalPositions: total,
    });
  const positions = await analyzeGamePositions({
    ...input,
    onProgress(progress) {
      completed = progress.completedPositions;
      report("analysis");
    },
  });
  input.signal?.throwIfAborted();
  const preliminary = buildWholeGameReview({ game: input.game, positions });
  const severity = new Set(["inaccuracy", "mistake", "blunder"]);
  const enrichments = preliminary.moves.filter((move) => {
    const position = positions[move.ply - 1];
    const hasSingleCandidate =
      position?.status === "analyzed" &&
      position.analysis.candidates?.length === 1;
    const favorableMate =
      move.playerEvaluationBefore?.kind === "mate" &&
      move.playerEvaluationBefore.outcome === "favorable";
    const couldEarnSpecial =
      move.playedBestMove === true ||
      favorableMate ||
      (move.classification.status === "classified" &&
        severity.has(move.classification.classification));
    return hasSingleCandidate && couldEarnSpecial;
  });
  total = input.game.positions.length + enrichments.length;
  report(enrichments.length > 0 ? "enrichment" : "analysis");
  for (const move of enrichments) {
    const position = positions[move.ply - 1];
    if (!position || position.status !== "analyzed") continue;
    input.signal?.throwIfAborted();
    position.analysis = await input.analyzer.analyzePosition({
      fen: move.fenBefore,
      limit: input.limit,
      candidateCount: REVIEW_SEARCH_PLAN.enrichment.candidates,
      signal: input.signal,
    });
    completed += 1;
    report("enrichment");
  }
  input.signal?.throwIfAborted();
  const enriched = buildWholeGameReview({ game: input.game, positions });
  const confirmations = enriched.moves.filter((move) =>
    needsGreatConfirmation({
      fenBefore: move.fenBefore,
      playedMoveUci: move.uci,
      player: move.player,
      ordinary: move.classification,
      analysisBefore: move.analysisBefore,
      analysisAfter: move.analysisAfter,
      terminalResult: move.terminalOutcome?.result ?? null,
    }),
  );
  total += confirmations.length;
  if (confirmations.length > 0) report("confirmation");
  for (const move of confirmations) {
    const position = positions[move.ply - 1];
    if (!position || position.status !== "analyzed") continue;
    const original = position.analysis;
    const requested = {
      kind: "depth" as const,
      value: REVIEW_SEARCH_PLAN.confirmation.depth,
    };
    try {
      const confirmed = await analyzeWithRetry(input.analyzer, {
        fen: move.fenBefore,
        limit: requested,
        candidateCount: REVIEW_SEARCH_PLAN.confirmation.candidates,
        signal: input.signal,
      });
      position.analysis = {
        ...confirmed,
        greatConfirmation: {
          status: "confirmed",
          purpose: "great-boundary",
          original: {
            evaluation: original.evaluation,
            bestMoveUci: original.bestMoveUci,
            principalVariationUci: original.principalVariationUci,
            candidates: original.candidates,
            limit: original.limit,
          },
        },
      };
    } catch (error) {
      if (isAbort(error, input.signal)) throw error;
      position.analysis = {
        ...original,
        greatConfirmation: {
          status: "unavailable",
          purpose: "great-boundary",
          requested,
          reason: errorReason(error),
        },
      };
    }
    completed += 1;
    report("confirmation");
  }
  input.signal?.throwIfAborted();
  // Nothing was confirmed, so this review still matches the evidence.
  if (confirmations.length === 0) return enriched;
  return buildWholeGameReview({ game: input.game, positions });
}
