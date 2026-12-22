import { ORDINARY_CLASSIFICATION_THRESHOLDS } from "@/lib/review/classification";
import { EXPLANATION_STATE_BOUNDS_CENTIPAWNS } from "@/lib/review/move-explanation";

export const TRAINING_METHODOLOGY_VERSION = "chessed-training-v1";

/**
 * How practice positions are chosen and answers are judged. Every number is on
 * the outcome-expectation scale the review already uses, so practice never
 * holds a move to a different standard than the review did.
 */
export const TRAINING_POLICY = {
  /**
   * Costs below this are Good or better in a review. The same line decides
   * whether a mistake is worth practising and whether an answer is accepted.
   */
  acceptedOutcomeCost:
    ORDINARY_CLASSIFICATION_THRESHOLDS.inaccuracyMinimumOutcomeDrop,
  /**
   * From here on a review calls a position winning or losing. A game that is
   * lost with every move, or still won after the one played, has nothing worth
   * finding, and an answer that keeps it won is good enough.
   */
  decidedCentipawns: EXPLANATION_STATE_BOUNDS_CENTIPAWNS.decisive,
  /**
   * A missed mate this short is always an exercise, and only a forced mate
   * solves it, even though other moves may still be completely winning.
   */
  shortMateMoves: 3,
  /**
   * The review's own ranking settles an answer only when it is clear-cut: at
   * most this far behind the best move, or at least that far. Anything between
   * is checked again, deeper and against the other moves in question.
   */
  settledAcceptanceCost:
    ORDINARY_CLASSIFICATION_THRESHOLDS.equivalentBestMaximumOutcomeDrop,
  settledRejectionCost:
    ORDINARY_CLASSIFICATION_THRESHOLDS.mistakeMinimumOutcomeDrop,
  /** Depth of that check; the review confirms its own close calls at it too. */
  checkDepth: 16,
  /** Positions offered at a time, costliest first. */
  sessionSize: 10,
} as const;
