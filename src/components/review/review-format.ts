import type { EvaluationGraphPoint } from "@/lib/review/evaluation-graph";
import { formatEvaluation } from "@/lib/review/format-evaluation";
import type { ReviewMove } from "@/lib/review/game-review";
import type { TerminalReason } from "@/lib/review/interfaces";
import type { PlayerAccuracy } from "@/lib/review/accuracy";
import { shownLabel, type ShownLabel } from "@/lib/review/shown-label";

const LABELS: Record<ShownLabel, string> = {
  best: "Best",
  good: "Good",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  blunder: "Blunder",
  great: "Great",
  brilliant: "Brilliant",
  miss: "Miss",
};

export interface MoveLabel {
  key: ShownLabel | "unavailable";
  text: string;
}

export function moveLabel(
  move: Pick<ReviewMove, "classification" | "specialClassification">,
): MoveLabel {
  const key = shownLabel(move);
  return key
    ? { key, text: LABELS[key] }
    : { key: "unavailable", text: "Unavailable" };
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
