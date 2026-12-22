import type { TerminalState } from "@/lib/chess/terminal";
import { outcomeExpectation } from "@/lib/review/accuracy";
import { centipawnsToOutcomeExpectation } from "@/lib/review/classification";
import type { ReviewMove } from "@/lib/review/game-review";
import type {
  EngineCandidate,
  EngineEvaluation,
} from "@/lib/review/interfaces";
import {
  toPlayerRelativeEvaluation,
  type PlayerColor,
} from "@/lib/review/move-quality";

import { TRAINING_POLICY } from "./policy";

/** One move in the practice position and what is known about it. */
export interface JudgedLine {
  moveUci: string;
  /** White-relative, or null when no engine has looked at the move. */
  evaluation: EngineEvaluation | null;
  /** Depth of the search the evaluation comes from. */
  depth: number | null;
  /** Set when the move itself ends the game. */
  ending: TerminalState | null;
  /** The move followed by the engine's continuation. */
  lineUci: readonly string[];
}

const WON = centipawnsToOutcomeExpectation(TRAINING_POLICY.decidedCentipawns);
const LOST = centipawnsToOutcomeExpectation(-TRAINING_POLICY.decidedCentipawns);

/** The move from the game. Its evaluation comes from the next position. */
export function gameLine(move: ReviewMove): JudgedLine {
  const { analysisAfter, player, terminalOutcome } = move;
  const opponent = player === "white" ? "black" : "white";
  return {
    moveUci: move.uci,
    evaluation: move.evaluationAfter,
    depth: analysisAfter?.limit.achievedDepth ?? null,
    ending: terminalOutcome && {
      reason: terminalOutcome.reason,
      winner:
        terminalOutcome.result === "draw"
          ? null
          : terminalOutcome.result === "win"
            ? player
            : opponent,
    },
    lineUci: [move.uci, ...(analysisAfter?.principalVariationUci ?? [])],
  };
}

/** The review's first choice. */
export function bestLine(move: ReviewMove): JudgedLine {
  const best = move.bestMoveUci ?? move.uci;
  return {
    moveUci: best,
    evaluation: move.evaluationBefore,
    depth: move.analysisBefore?.limit.achievedDepth ?? null,
    ending: null,
    lineUci:
      move.principalVariationUci[0] === best
        ? move.principalVariationUci
        : [best],
  };
}

export function engineLine(
  candidate: EngineCandidate,
  depth: number | null,
): JudgedLine {
  return {
    moveUci: candidate.moveUci,
    evaluation: candidate.evaluation,
    depth,
    ending: null,
    lineUci: candidate.principalVariationUci,
  };
}

function expectationOf(line: JudgedLine, player: PlayerColor): number | null {
  if (line.ending) {
    const { reason, winner } = line.ending;
    return outcomeExpectation({
      kind: "terminal",
      reason,
      result: winner === null ? "draw" : winner === player ? "win" : "loss",
    });
  }
  return (
    line.evaluation &&
    outcomeExpectation({
      kind: "engine",
      evaluation: toPlayerRelativeEvaluation(line.evaluation, player),
    })
  );
}

/** Outcome expectation a move gives up against another one, when known. */
export function costOf(
  line: JudgedLine,
  reference: JudgedLine,
  player: PlayerColor,
): number | null {
  const best = expectationOf(reference, player);
  const actual = expectationOf(line, player);
  return best === null || actual === null ? null : Math.max(0, best - actual);
}

/** Moves until the mate a line forces for the player, if it does. */
export function forcedMateFor(
  line: JudgedLine,
  player: PlayerColor,
): number | null {
  if (line.ending) {
    return line.ending.winner === player ? 0 : null;
  }
  if (line.evaluation?.kind !== "mate") return null;
  const relative = toPlayerRelativeEvaluation(line.evaluation, player);
  return relative.kind === "mate" && relative.outcome === "favorable"
    ? relative.moves
    : null;
}

export function isWon(line: JudgedLine, player: PlayerColor): boolean {
  return (expectationOf(line, player) ?? 0) >= WON;
}

export function isLost(line: JudgedLine, player: PlayerColor): boolean {
  return (expectationOf(line, player) ?? 1) <= LOST;
}

/** Whether the best move mates so soon that nothing less will do. */
export function asksForMate(best: JudgedLine, player: PlayerColor): boolean {
  const mate = forcedMateFor(best, player);
  return mate !== null && mate <= TRAINING_POLICY.shortMateMoves;
}

/** Whether a move is good enough, held against the strongest one known. */
export function isGoodEnough(
  line: JudgedLine,
  strongest: JudgedLine,
  player: PlayerColor,
): boolean {
  if (asksForMate(strongest, player)) {
    return forcedMateFor(line, player) !== null;
  }
  const cost = costOf(line, strongest, player);
  if (cost === null) return false;
  return cost < TRAINING_POLICY.acceptedOutcomeCost || isWon(line, player);
}

/**
 * Whether a move falls so far short that a deeper look would not save it. One
 * that wins, or nearly does, never does: it may also mate where a mate is
 * asked for.
 */
export function isClearlyTooLittle(
  line: JudgedLine,
  strongest: JudgedLine,
  player: PlayerColor,
): boolean {
  const { acceptedOutcomeCost, settledRejectionCost } = TRAINING_POLICY;
  const cost = costOf(line, strongest, player);
  const expectation = expectationOf(line, player);
  return (
    cost !== null &&
    expectation !== null &&
    cost >= settledRejectionCost &&
    expectation < WON - (settledRejectionCost - acceptedOutcomeCost)
  );
}

/** Whether there was anything to find beyond the move played in the game. */
export function isWorthFinding(
  strongest: JudgedLine,
  game: JudgedLine,
  player: PlayerColor,
): boolean {
  return !isLost(strongest, player) && !isGoodEnough(game, strongest, player);
}
