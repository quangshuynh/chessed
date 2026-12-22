import { repetitionKey } from "@/lib/chess/terminal";
import { scoreMoveAccuracy } from "@/lib/review/accuracy";
import type { ReviewMove, WholeGameReview } from "@/lib/review/game-review";
import type { PlayerColor } from "@/lib/review/move-quality";

import { TRAINING_POLICY } from "./policy";
import { practiceStateOf, type PracticeOutcomes } from "./practice-outcome";

/** The label the review itself shows for the move. */
export type PracticeKind = "blunder" | "mistake" | "miss" | "inaccuracy";

export interface PracticePosition {
  /** The reviewed game move, with every observation practice relies on. */
  move: ReviewMove;
  kind: PracticeKind;
  /** Outcome expectation the game move gave up, from 0 to 1. */
  outcomeCost: number;
}

function practiceKind(move: ReviewMove): PracticeKind | null {
  if (move.specialClassification?.classification === "miss") return "miss";
  if (move.classification.status !== "classified") return null;
  const { classification } = move.classification;
  return classification === "best" || classification === "good"
    ? null
    : classification;
}

function missedShortMate(move: ReviewMove): boolean {
  const before = move.playerEvaluationBefore;
  return (
    before?.kind === "mate" &&
    before.outcome === "favorable" &&
    before.moves <= TRAINING_POLICY.shortMateMoves
  );
}

function practicePosition(
  move: ReviewMove,
  includeInaccuracies: boolean,
): PracticePosition | null {
  const kind = practiceKind(move);
  if (!kind || (kind === "inaccuracy" && !includeInaccuracies)) return null;
  // Without a better move to find, there is nothing to practise. This also
  // covers positions with a single legal move.
  if (!move.bestMoveUci || move.playedBestMove !== false) return null;
  const accuracy = scoreMoveAccuracy(move);
  if (accuracy.status !== "scored") return null;
  const worthwhile =
    accuracy.outcomeDrop >= TRAINING_POLICY.acceptedOutcomeCost ||
    (kind === "miss" && missedShortMate(move));
  return worthwhile ? { move, kind, outcomeCost: accuracy.outcomeDrop } : null;
}

/**
 * Every position where one player had a clearly better move, in game order.
 * A position that came up more than once is offered at its costliest.
 */
export function selectPracticePositions(
  review: Pick<WholeGameReview, "moves">,
  side: PlayerColor,
  options: { includeInaccuracies?: boolean } = {},
): PracticePosition[] {
  const byPosition = new Map<string, PracticePosition>();
  for (const move of review.moves) {
    if (move.player !== side) continue;
    const position = practicePosition(
      move,
      options.includeInaccuracies ?? false,
    );
    if (!position) continue;
    const key = repetitionKey(move.fenBefore);
    const known = byPosition.get(key);
    if (!known || known.outcomeCost < position.outcomeCost) {
      byPosition.set(key, position);
    }
  }
  return [...byPosition.values()].sort(
    (left, right) => left.move.ply - right.move.ply,
  );
}

/** Picks the costliest positions for one sitting, kept in game order. */
export function choosePracticeSet(
  positions: readonly PracticePosition[],
  options: { size?: number; exclude?: ReadonlySet<number> } = {},
): PracticePosition[] {
  return positions
    .filter(({ move }) => !options.exclude?.has(move.ply))
    .sort((left, right) => right.outcomeCost - left.outcomeCost)
    .slice(0, options.size ?? TRAINING_POLICY.sessionSize)
    .sort((left, right) => left.move.ply - right.move.ply);
}

/** One sitting: what is still open first, and everything again after that. */
export function nextPracticeSet(
  positions: readonly PracticePosition[],
  outcomes: PracticeOutcomes,
): PracticePosition[] {
  const inState = (state: ReturnType<typeof practiceStateOf>) =>
    positions.filter(
      ({ move }) => practiceStateOf(outcomes, move.ply) === state,
    );
  const open = inState("open");
  return choosePracticeSet(open.length > 0 ? open : inState("solved"));
}
