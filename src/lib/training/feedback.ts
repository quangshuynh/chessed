import { applyUci } from "@/lib/chess/board-moves";
import { pieceNameAt } from "@/lib/chess/describe-position";
import { uciMoveToSan } from "@/lib/chess/notation";
import { formatEvaluation } from "@/lib/review/format-evaluation";
import type { TerminalReason } from "@/lib/review/interfaces";
import { explainMove } from "@/lib/review/move-explanation";
import {
  toPlayerRelativeEvaluation,
  type PlayerColor,
} from "@/lib/review/move-quality";
import type { ErrorLabel } from "@/lib/review/shown-label";

import type { AttemptGrade, AttemptJudgement } from "./judge-attempt";
import { asksForMate, forcedMateFor, isLost, isWon } from "./judged-line";
import type { PracticePosition } from "./practice-positions";

export interface PracticeFeedback {
  tone: "success" | "partial" | "miss" | "neutral";
  headline: string;
  detail: string;
}

const TASKS: Record<ErrorLabel, string> = {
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

const SIDE_NAMES: Record<PlayerColor, string> = {
  white: "White",
  black: "Black",
};

/** What to do in a position, without a word about the moves involved. */
export function describeTask({
  kind,
  move,
}: PracticePosition): PracticeFeedback {
  return {
    tone: "neutral",
    headline: `Move ${move.moveNumber}, ${SIDE_NAMES[move.player]} to move`,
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
  { move }: PracticePosition,
  { attempt, strongest, verdict }: AttemptJudgement,
  san: string,
): string {
  if (attempt.ending && attempt.ending.reason !== "checkmate") {
    return `${san} ${DRAWS[attempt.ending.reason]}, and there was more than a draw to play for.`;
  }
  if (!attempt.evaluation || !strongest.evaluation) {
    return `The review ranked three moves above ${san}, and the third is already not enough.`;
  }
  const outlook = toPlayerRelativeEvaluation(attempt.evaluation, move.player);
  if (outlook.kind === "mate" && outlook.outcome === "unfavorable") {
    return `${san} allows a forced mate in ${outlook.moves}.`;
  }
  const missedMate = asksForMate(strongest, move.player);
  const scores = `${formatEvaluation(attempt.evaluation)}, against ${formatEvaluation(strongest.evaluation)} for the best move.`;
  if (verdict === "improved") {
    return missedMate
      ? `${san} improves on ${move.san}, but there is a forced mate here.`
      : `${san} improves on ${move.san}, but there is something stronger. The engine gives it ${scores}`;
  }
  if (missedMate) return `There is a forced mate here, and ${san} misses it.`;
  const after = applyUci(move.fenBefore, attempt.moveUci);
  const reply =
    after && attempt.lineUci[1]
      ? uciMoveToSan(after.fen, attempt.lineUci[1])
      : null;
  return reply
    ? `The engine answers ${san} with ${reply} and gives ${scores}`
    : `The engine gives ${san} ${scores}`;
}

/** Why a position turned out to hold nothing worth finding. */
function withdrawal(
  { move }: PracticePosition,
  { depth, game, strongest }: AttemptJudgement,
  best: string,
): string {
  const side = SIDE_NAMES[move.player];
  if (isLost(strongest, move.player)) {
    return `At depth ${depth} the engine considers ${side} lost here even with the best move.`;
  }
  if (isWon(game, move.player)) {
    return `At depth ${depth} the game move, ${move.san}, still leaves ${side} winning.`;
  }
  return `At depth ${depth}, ${best} is no real improvement on the game move, ${move.san}.`;
}

/** Puts a judgement into words, using only what the judgement rests on. */
export function describeJudgement(
  position: PracticePosition,
  judgement: AttemptJudgement,
): PracticeFeedback {
  const { move } = position;
  const name = (uci: string) => uciMoveToSan(move.fenBefore, uci) ?? uci;
  const san = name(judgement.attempt.moveUci);
  const best = name(judgement.best.moveUci);
  switch (judgement.verdict) {
    case "solved":
      return {
        tone: "success",
        ...success(judgement, move.player, san, best),
      };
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
        headline: "This position does not count",
        detail: withdrawal(position, judgement, best),
      };
    case "inconclusive":
      return {
        tone: "neutral",
        headline: "This move could not be checked",
        detail: `The engine is not available, and the saved review ${
          judgement.attempt.evaluation
            ? `alone is too close to call on ${san}`
            : `does not cover ${san}`
        }. This try does not count.`,
      };
  }
}

const SUCCESS_HEADLINES: Record<AttemptGrade, string> = {
  checkmate: "Checkmate",
  "first-choice": "Best move",
  stronger: "Even better",
  equivalent: "Just as good",
  "slower-mate": "Good move",
  "strong-alternative": "Good move",
  "still-winning": "Good move",
};

function success(
  { attempt, best: bestLine, depth, grade }: AttemptJudgement,
  player: PlayerColor,
  san: string,
  best: string,
): Pick<PracticeFeedback, "headline" | "detail"> {
  if (attempt.ending && attempt.ending.reason !== "checkmate") {
    return {
      headline: grade === "first-choice" ? "Best move" : "Good move",
      detail: `${san} ${DRAWS[attempt.ending.reason]}, and a draw is as much as there was here.`,
    };
  }
  const firstChoice = `The engine's first choice, ${best},`;
  const details: Record<AttemptGrade, string> = {
    checkmate: `${san} ends the game.`,
    "first-choice": `${san} is the engine's first choice.`,
    stronger: `At depth ${depth} the engine prefers ${san} to the review's first choice, ${best}.`,
    equivalent: `The engine rates ${san} level with its first choice, ${best}.`,
    "slower-mate": `${san} forces mate in ${forcedMateFor(attempt, player)}. ${firstChoice} does it in ${forcedMateFor(bestLine, player)}.`,
    "strong-alternative": `${san} costs very little against the engine's first choice, ${best}.`,
    "still-winning": `${san} keeps a winning position. ${firstChoice} is stronger still.`,
  };
  const key = grade ?? "equivalent";
  return { headline: SUCCESS_HEADLINES[key], detail: details[key] };
}
