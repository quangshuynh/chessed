import { applyUci } from "@/lib/chess/board-moves";
import { pieceNameAt } from "@/lib/chess/describe-position";
import { uciMoveToSan } from "@/lib/chess/notation";
import type { TerminalReason } from "@/lib/review/interfaces";
import { explainMove } from "@/lib/review/move-explanation";
import { toPlayerRelativeEvaluation } from "@/lib/review/move-quality";

import type { AttemptJudgement, JudgedLine } from "./judge-attempt";
import { TRAINING_POLICY } from "./policy";
import type { PracticeKind, PracticePosition } from "./practice-positions";

export interface PracticeFeedback {
  tone: "success" | "partial" | "miss" | "neutral";
  headline: string;
  detail: string;
}

const TASKS: Record<PracticeKind, string> = {
  blunder: "The move played here was a blunder. Find a stronger one.",
  mistake: "The move played here was a mistake. Find a stronger one.",
  inaccuracy: "The move played here was an inaccuracy. Find a stronger one.",
  miss: "The move played here missed a chance. Find it.",
};

const DRAWS: Record<Exclude<TerminalReason, "checkmate">, string> = {
  stalemate: "is stalemate",
  "insufficient-material": "leaves too little material to win",
  "threefold-repetition": "repeats the position a third time",
  "fifty-move-rule": "completes the fifty-move rule",
  draw: "ends the game in a draw",
};

/** What to do in a position, without a word about the moves involved. */
export function describeTask({
  kind,
  move,
}: PracticePosition): PracticeFeedback {
  const side = move.player === "white" ? "White" : "Black";
  return {
    tone: "neutral",
    headline: `Move ${move.moveNumber}, ${side} to move`,
    detail: TASKS[kind],
  };
}

/** Names the piece to move and leaves the move itself to the player. */
export function describeHint({ move }: PracticePosition): string | null {
  const square = move.bestMoveUci?.slice(0, 2);
  const piece = square && pieceNameAt(move.fenBefore, square);
  return piece ? `Try the ${piece} on ${square}.` : null;
}

/** The engine's move, and what the review says about the one played. */
export function describeSolution({ move }: PracticePosition): PracticeFeedback {
  const best =
    move.bestMoveUci && uciMoveToSan(move.fenBefore, move.bestMoveUci);
  return {
    tone: "neutral",
    headline: `${best} was the move`,
    detail: `In the game, ${move.san} was played. ${explainMove(move).summary}`,
  };
}

/** Why an answer fell short. Must not give the solution away. */
function shortcoming(
  position: PracticePosition,
  judgement: AttemptJudgement,
  san: string,
): string {
  const { fenBefore, player, san: gameSan } = position.move;
  const { attempt, reference, verdict } = judgement;
  if (attempt.ending && attempt.ending.reason !== "checkmate") {
    return `${san} ${DRAWS[attempt.ending.reason]}, and there was more than a draw to play for.`;
  }
  if (!attempt.evaluation) {
    return `The review ranked three moves above ${san}, and the third is already not enough.`;
  }
  const outlook = toPlayerRelativeEvaluation(attempt.evaluation, player);
  if (outlook.kind === "mate" && outlook.outcome === "unfavorable") {
    return `${san} allows a forced mate in ${outlook.moves}.`;
  }
  const missedMate = hasShortMate(reference, position);
  if (verdict === "improved") {
    return missedMate
      ? `${san} improves on ${gameSan}, but there is a forced mate here.`
      : `${san} improves on ${gameSan}, but there is something stronger.`;
  }
  if (missedMate) return `There is a forced mate here, and ${san} misses it.`;
  const after = applyUci(fenBefore, attempt.moveUci);
  const reply =
    after && attempt.lineUci[1]
      ? uciMoveToSan(after.fen, attempt.lineUci[1])
      : null;
  return reply
    ? `The engine answers ${san} with ${reply}.`
    : `${san} gives up too much.`;
}

function hasShortMate(line: JudgedLine, position: PracticePosition): boolean {
  if (line.evaluation?.kind !== "mate") return false;
  const outlook = toPlayerRelativeEvaluation(
    line.evaluation,
    position.move.player,
  );
  return (
    outlook.kind === "mate" &&
    outlook.outcome === "favorable" &&
    outlook.moves <= TRAINING_POLICY.shortMateMoves
  );
}

/** Puts a judgement into words, using only what the judgement rests on. */
export function describeJudgement(
  position: PracticePosition,
  judgement: AttemptJudgement,
): PracticeFeedback {
  const { move } = position;
  const name = (uci: string) => uciMoveToSan(move.fenBefore, uci) ?? uci;
  const san = name(judgement.attempt.moveUci);
  const best = name(move.bestMoveUci ?? judgement.reference.moveUci);
  switch (judgement.verdict) {
    case "solved":
      return { tone: "success", ...success(judgement, san, best) };
    case "improved":
      return {
        tone: "partial",
        headline: "Better, but not enough",
        detail: shortcoming(position, judgement, san),
      };
    case "repeated":
      return {
        tone: "miss",
        headline: "That is the game move",
        detail: `${san} is what was played. There is something stronger.`,
      };
    case "rejected":
      return {
        tone: "miss",
        headline: "Not this one",
        detail: shortcoming(position, judgement, san),
      };
    case "disputed":
      return {
        tone: "neutral",
        headline: "A closer call than the review thought",
        detail: `At depth ${judgement.depth} the game move ${move.san} holds up, so this position does not count.`,
      };
    case "inconclusive":
      return {
        tone: "neutral",
        headline: "This move could not be checked",
        detail: `The engine is not available, and the saved review does not cover ${san}. This try does not count.`,
      };
  }
}

function success(
  judgement: AttemptJudgement,
  san: string,
  best: string,
): Pick<PracticeFeedback, "headline" | "detail"> {
  const { attempt, grade, reference } = judgement;
  if (grade === "checkmate") {
    return { headline: "Checkmate", detail: `${san} ends the game.` };
  }
  if (grade === "first-choice") {
    return {
      headline: "Best move",
      detail: `${san} is the engine's first choice.`,
    };
  }
  if (attempt.ending && attempt.ending.reason !== "checkmate") {
    return {
      headline: "Good move",
      detail: `${san} ${DRAWS[attempt.ending.reason]}, and a draw is as much as there was here.`,
    };
  }
  if (attempt.moveUci === reference.moveUci) {
    return {
      headline: "Even better",
      detail: `At depth ${judgement.depth} the engine prefers ${san} to the review's first choice, ${best}.`,
    };
  }
  return grade === "equivalent"
    ? {
        headline: "Just as good",
        detail: `The engine rates ${san} level with its first choice, ${best}.`,
      }
    : {
        headline: "Good move",
        detail: `${san} costs very little against the engine's first choice, ${best}.`,
      };
}
