import type { OrdinaryMoveClassification } from "@/lib/review/classification";
import type { EvaluationGraphPoint } from "@/lib/review/evaluation-graph";
import type { ReviewMove } from "@/lib/review/game-review";
import type { EngineEvaluation, TerminalReason } from "@/lib/review/interfaces";
import type { SpecialMoveClassification } from "@/lib/review/special-classification";
import type { PlayerAccuracy } from "@/lib/review/accuracy";

const CLASSIFICATION_LABELS: Record<OrdinaryMoveClassification, string> = {
  best: "Best",
  good: "Good",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  blunder: "Blunder",
};
const SPECIAL_CLASSIFICATION_LABELS: Record<SpecialMoveClassification, string> =
  {
    great: "Great",
    brilliant: "Brilliant",
    miss: "Miss",
  };

export function formatEvaluation(evaluation: EngineEvaluation): string {
  if (evaluation.kind === "mate") {
    return evaluation.moves < 0
      ? `-M${Math.abs(evaluation.moves)}`
      : `M${evaluation.moves}`;
  }
  if (evaluation.value === 0) return "0.00";
  const pawns = evaluation.value / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

export function formatSpecialClassification(
  classification: SpecialMoveClassification,
): string {
  return SPECIAL_CLASSIFICATION_LABELS[classification];
}

export function formatClassification(
  classification: OrdinaryMoveClassification,
): string {
  return CLASSIFICATION_LABELS[classification];
}

export interface MoveLabel {
  key: OrdinaryMoveClassification | SpecialMoveClassification | "unavailable";
  text: string;
}

/** The one label shown for a move; a special label wins over the ordinary. */
export function moveLabel(
  move: Pick<ReviewMove, "classification" | "specialClassification">,
): MoveLabel {
  if (move.specialClassification) {
    const key = move.specialClassification.classification;
    return { key, text: formatSpecialClassification(key) };
  }
  if (move.classification.status === "classified") {
    const key = move.classification.classification;
    return { key, text: formatClassification(key) };
  }
  return { key: "unavailable", text: "Unavailable" };
}

export function formatTerminalReason(reason: TerminalReason): string {
  const labels: Record<TerminalReason, string> = {
    checkmate: "Checkmate",
    stalemate: "Stalemate",
    "insufficient-material": "Draw by insufficient material",
    "threefold-repetition": "Draw by threefold repetition",
    "fifty-move-rule": "Draw by fifty-move rule",
    draw: "Draw",
  };
  return labels[reason];
}

export function formatAccuracy(value: number | null): string | null {
  return value === null ? null : `${value.toFixed(1)}%`;
}

export function formatAccuracyCoverage(accuracy: PlayerAccuracy): string {
  const scored = `${accuracy.scoredMoveCount} scored`;
  return accuracy.unavailableMoveCount > 0
    ? `${scored} · ${accuracy.unavailableMoveCount} unavailable`
    : scored;
}

/**
 * The semantic value of a graph position. Mate and terminal outcomes keep their
 * own wording so a bounded plot never reads back as a fake centipawn score.
 */
export function formatGraphPointValue(point: EvaluationGraphPoint): string {
  if (point.evaluation) return formatEvaluation(point.evaluation);
  if (point.terminal) return formatTerminalReason(point.terminal.reason);
  return "Unavailable";
}
