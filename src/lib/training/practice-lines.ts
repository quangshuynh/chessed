import type { LineId } from "./exploration";
import {
  bestLine,
  gameLine,
  type AttemptJudgement,
  type JudgedLine,
} from "./judge-attempt";
import type { PracticePosition } from "./practice-positions";

export interface PracticeLine {
  id: Exclude<LineId, "own">;
  line: JudgedLine;
  /** Search depth behind the evaluation, when an engine gave one. */
  depth: number | null;
}

/**
 * What there is to compare once a position is done: the player's answer, the
 * strongest move, and the game move with its refutation, each shown once. All
 * of them come from the same search, so their evaluations can be compared.
 */
export function practiceLines(
  { move }: PracticePosition,
  judgement: AttemptJudgement | null,
): PracticeLine[] {
  const reference = judgement?.reference ?? bestLine(move);
  const game = judgement?.game ?? gameLine(move);
  const attempt = judgement?.attempt ?? null;
  const depth =
    judgement?.basis === "check"
      ? judgement.depth
      : (move.analysisBefore?.limit.achievedDepth ?? null);
  const lines: PracticeLine[] = [];
  if (attempt && attempt.moveUci !== game.moveUci) {
    lines.push({ id: "attempt", line: attempt, depth });
  }
  if (attempt?.moveUci !== reference.moveUci) {
    lines.push({ id: "best", line: reference, depth });
  }
  lines.push({ id: "game", line: game, depth });
  return lines;
}
