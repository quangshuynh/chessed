import type { LineId } from "./exploration";
import type { AttemptJudgement } from "./judge-attempt";
import { bestLine, gameLine, type JudgedLine } from "./judged-line";
import type { PracticePosition } from "./practice-positions";

export interface PracticeLine {
  id: Exclude<LineId, "own">;
  line: JudgedLine;
}

/**
 * What there is to compare once a position is done: the player's answer, the
 * review's first choice, and the game move with its refutation. Every move is
 * listed once, as the search that settled the position rates it.
 */
export function practiceLines(
  { move }: PracticePosition,
  judgement: AttemptJudgement | null,
  attemptUci: string | null,
): PracticeLine[] {
  const best = judgement?.best ?? bestLine(move);
  const game = judgement?.game ?? gameLine(move);
  const attempt = attemptUci !== null && judgement ? judgement.attempt : null;
  const lines: PracticeLine[] = [];
  if (attempt && attempt.moveUci !== game.moveUci) {
    lines.push({ id: "attempt", line: attempt });
  }
  if (attempt?.moveUci !== best.moveUci) {
    lines.push({ id: "best", line: best });
  }
  lines.push({ id: "game", line: game });
  return lines;
}
