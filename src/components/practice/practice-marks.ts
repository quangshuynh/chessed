import type { RibbonMark } from "@/components/game-ribbon";
import {
  practiceStateOf,
  type PracticeOutcomes,
} from "@/lib/training/practice-outcome";

/** Marks for a game's practice positions. Withdrawn ones leave no trace. */
export function practiceMarks(
  plies: readonly number[],
  outcomes: PracticeOutcomes | undefined,
  currentPly?: number,
): RibbonMark[] {
  return plies.flatMap((ply): RibbonMark[] => {
    if (ply === currentPly) return [{ ply, state: "current" }];
    const state = practiceStateOf(outcomes, ply);
    return state === "withdrawn" ? [] : [{ ply, state }];
  });
}
