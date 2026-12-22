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

/** The labels that say a clearly better move was there. */
export type ErrorLabel = Extract<
  ShownLabel,
  "inaccuracy" | "mistake" | "miss" | "blunder"
>;

export function errorLabel(
  move: Parameters<typeof shownLabel>[0],
): ErrorLabel | null {
  const label = shownLabel(move);
  switch (label) {
    case "inaccuracy":
    case "mistake":
    case "miss":
    case "blunder":
      return label;
    default:
      return null;
  }
}
