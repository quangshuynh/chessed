import type { OrdinaryMoveClassification } from "./classification";
import type { ReviewMove } from "./game-review";
import type { SpecialMoveClassification } from "./special-classification";

export type ShownLabel = OrdinaryMoveClassification | SpecialMoveClassification;

/**
 * The one label a move is shown and counted under. A special label replaces
 * the ordinary one: a Miss is not a Blunder as well.
 */
export function shownLabel(
  move: Pick<ReviewMove, "classification" | "specialClassification">,
): ShownLabel | null {
  if (move.specialClassification) {
    return move.specialClassification.classification;
  }
  return move.classification.status === "classified"
    ? move.classification.classification
    : null;
}
