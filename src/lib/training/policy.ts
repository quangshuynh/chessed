import { ORDINARY_CLASSIFICATION_THRESHOLDS } from "@/lib/review/classification";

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
   * A missed mate this short is always an exercise, and only a forced mate
   * solves it, even though other moves may still be completely winning.
   */
  shortMateMoves: 3,
  /** Positions offered at a time, costliest first. */
  sessionSize: 10,
} as const;
