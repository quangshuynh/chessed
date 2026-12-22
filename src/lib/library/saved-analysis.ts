import {
  ENGINE_BUILD,
  REVIEW_SEARCH_PLAN,
} from "@/lib/analysis/engine-profile";
import type { ParsedReviewGame } from "@/lib/chess/types";
import { ACCURACY_METHODOLOGY_VERSION } from "@/lib/review/accuracy";
import {
  buildEvaluationGraph,
  EVALUATION_TRACE_VERSION,
  toEvaluationTrace,
} from "@/lib/review/evaluation-graph";
import {
  buildWholeGameReview,
  REVIEW_METHODOLOGY_VERSION,
  type WholeGameReview,
} from "@/lib/review/game-review";
import type {
  GamePositionAnalysis,
  PositionAnalysis,
} from "@/lib/review/interfaces";
import type { PlayerColor } from "@/lib/review/move-quality";
import { extractPositionEvidence } from "@/lib/review/position-evidence";
import { TRAINING_METHODOLOGY_VERSION } from "@/lib/training/policy";
import {
  practicePliesByCost,
  selectPracticePositions,
} from "@/lib/training/practice-positions";

import {
  analysisCacheKey,
  CURRENT_ANALYSIS_PROFILE,
  type AnalysisProfile,
} from "./analysis-profile";
import type { SavedPlayerReview, SavedReviewSummary } from "./saved-game";
import { sha256Hex } from "./sha256";

/** Raw engine observations for one complete game. Nothing here is derived. */
export interface SavedAnalysis {
  /** Content and profile identity; see `analysisCacheKey`. */
  key: string;
  contentKey: string;
  /** The profile behind the key, readable for diagnosis. */
  profile: AnalysisProfile;
  completedAt: string;
  /** JSON text, so size and checksum describe exactly what is stored. */
  evidence: string;
  checksum: string;
}

function checksum(key: string, evidence: string): string {
  return sha256Hex(`${key}\n${evidence}`);
}

/** Guards against filing evidence under a configuration that did not make it. */
function matchesCurrentProfile(analysis: PositionAnalysis): boolean {
  const { baseline, confirmation } = REVIEW_SEARCH_PLAN;
  const expectedDepth =
    analysis.greatConfirmation?.status === "confirmed"
      ? confirmation.depth
      : baseline.depth;
  return (
    analysis.engine.name === ENGINE_BUILD.name &&
    analysis.engine.version === ENGINE_BUILD.version &&
    analysis.limit.requested.value === expectedDepth
  );
}

/** Whether a review was built from exactly this start and these moves. */
export function reviewDescribesGame(
  review: WholeGameReview,
  game: ParsedReviewGame,
): boolean {
  return (
    review.metadata.startingFen === game.startingFen &&
    review.moves.length === game.moves.length &&
    review.moves.every((move, index) => move.uci === game.moves[index].uci)
  );
}

/** Whether the engine failed at a double check that this review depends on. */
export function lacksConfirmation(review: WholeGameReview): boolean {
  return extractPositionEvidence(review).some(
    (position) =>
      position?.status === "analyzed" &&
      position.analysis.greatConfirmation?.status === "unavailable",
  );
}

/** Returns null unless the evidence is complete and from the current profile. */
export function encodeAnalysis(input: {
  contentKey: string;
  review: WholeGameReview;
  completedAt: string;
}): SavedAnalysis | null {
  const positions = extractPositionEvidence(input.review);
  const storable = positions.every(
    (position) =>
      position !== null &&
      (position.status === "terminal" ||
        matchesCurrentProfile(position.analysis)),
  );
  if (!storable || lacksConfirmation(input.review)) return null;
  const key = analysisCacheKey(input.contentKey);
  const evidence = JSON.stringify(positions);
  return {
    key,
    contentKey: input.contentKey,
    profile: CURRENT_ANALYSIS_PROFILE,
    completedAt: input.completedAt,
    evidence,
    checksum: checksum(key, evidence),
  };
}

function readRecord(value: unknown, key: string): SavedAnalysis | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Partial<SavedAnalysis>;
  return record.key === key &&
    typeof record.evidence === "string" &&
    typeof record.completedAt === "string" &&
    Number.isFinite(Date.parse(record.completedAt)) &&
    record.checksum === checksum(key, record.evidence)
    ? (record as SavedAnalysis)
    : null;
}

/**
 * Rebuilds a review from stored evidence with today's derivations. The review
 * builder checks every position, move, and best move against the game, so null
 * means the record cannot be trusted and must be replaced.
 */
export function decodeAnalysis(input: {
  value: unknown;
  contentKey: string;
  game: ParsedReviewGame;
}): WholeGameReview | null {
  const { game } = input;
  const record = readRecord(input.value, analysisCacheKey(input.contentKey));
  if (!record) return null;
  try {
    const positions = JSON.parse(record.evidence) as GamePositionAnalysis[];
    if (positions.length !== game.positions.length) return null;
    const review = buildWholeGameReview({ game, positions });
    const complete =
      review.provenance.unavailablePositionCount === 0 &&
      !lacksConfirmation(review);
    return complete ? review : null;
  } catch {
    return null;
  }
}

/** Changes whenever any number in a saved summary could come out differently. */
export const REVIEW_SUMMARY_VERSION = [
  REVIEW_METHODOLOGY_VERSION,
  ACCURACY_METHODOLOGY_VERSION,
  TRAINING_METHODOLOGY_VERSION,
  EVALUATION_TRACE_VERSION,
].join("+");

function summarizePlayer(
  review: WholeGameReview,
  color: PlayerColor,
): SavedPlayerReview {
  const moves = review.moves.filter((move) => move.player === color);
  const classified = (classification: string) =>
    moves.filter(
      (move) =>
        move.classification.status === "classified" &&
        move.classification.classification === classification,
    ).length;
  const practicePlies = (includeInaccuracies: boolean) =>
    practicePliesByCost(
      selectPracticePositions(review, color, { includeInaccuracies }),
    );
  return {
    accuracy: review.accuracy[color].value,
    inaccuracies: classified("inaccuracy"),
    mistakes: classified("mistake"),
    blunders: classified("blunder"),
    misses: moves.filter(
      (move) => move.specialClassification?.classification === "miss",
    ).length,
    practicePlies: {
      mistakes: practicePlies(false),
      withInaccuracies: practicePlies(true),
    },
  };
}

export function summarizeReview(input: {
  review: WholeGameReview;
  analysis: Pick<SavedAnalysis, "key" | "completedAt" | "evidence">;
}): SavedReviewSummary {
  return {
    analysisKey: input.analysis.key,
    completedAt: input.analysis.completedAt,
    evidenceBytes: input.analysis.evidence.length,
    summaryVersion: REVIEW_SUMMARY_VERSION,
    evaluationTrace: toEvaluationTrace(buildEvaluationGraph(input.review)),
    white: summarizePlayer(input.review, "white"),
    black: summarizePlayer(input.review, "black"),
  };
}
