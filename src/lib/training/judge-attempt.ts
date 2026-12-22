import { applyUci } from "@/lib/chess/board-moves";
import { terminalStateOf, type TerminalState } from "@/lib/chess/terminal";
import { outcomeExpectation } from "@/lib/review/accuracy";
import type { ReviewMove } from "@/lib/review/game-review";
import type {
  EngineCandidate,
  EngineEvaluation,
  PositionAnalysis,
  PositionAnalysisRequest,
} from "@/lib/review/interfaces";
import {
  toPlayerRelativeEvaluation,
  type PlayerColor,
} from "@/lib/review/move-quality";

import { TRAINING_POLICY } from "./policy";
import type { PracticePosition } from "./practice-positions";

/** Candidates the review ranks per position; see `REVIEW_SEARCH_PLAN`. */
const RANKED_CANDIDATES = 3;

/** One move in the practice position and what is known about it. */
export interface JudgedLine {
  moveUci: string;
  /** White-relative, or null when no engine has looked at the move. */
  evaluation: EngineEvaluation | null;
  /** Set when the move itself ends the game. */
  ending: TerminalState | null;
  /** The move followed by the engine's continuation. */
  lineUci: readonly string[];
}

export type AttemptVerdict =
  /** As good as the best move, or close enough. */
  | "solved"
  /** Clearly better than the game move, but still gives too much away. */
  | "improved"
  /** The very move played in the game. */
  | "repeated"
  | "rejected"
  /** The deeper check no longer considers the game move a mistake. */
  | "disputed"
  /** Nothing available can tell; never held against the player. */
  | "inconclusive";

export type AttemptGrade =
  "checkmate" | "first-choice" | "equivalent" | "strong-alternative";

export interface AttemptJudgement {
  verdict: AttemptVerdict;
  /** Why a solved position counts as solved. */
  grade: AttemptGrade | null;
  /** The rules, the finished review, or a new check of this answer. */
  basis: "rules" | "review" | "check";
  /** Search depth behind the decision, or null when the rules decided. */
  depth: number | null;
  /** Outcome expectation given up against the best move, when known. */
  cost: number | null;
  attempt: JudgedLine;
  /** The strongest move in the evidence that decided. */
  reference: JudgedLine;
  game: JudgedLine;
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

function costOf(
  line: JudgedLine,
  reference: JudgedLine,
  player: PlayerColor,
): number | null {
  const best = expectationOf(reference, player);
  const actual = expectationOf(line, player);
  return best === null || actual === null ? null : Math.max(0, best - actual);
}

function forcedMateFor(line: JudgedLine, player: PlayerColor): number | null {
  if (line.ending) {
    return line.ending.winner === player ? 0 : null;
  }
  if (line.evaluation?.kind !== "mate") return null;
  const relative = toPlayerRelativeEvaluation(line.evaluation, player);
  return relative.kind === "mate" && relative.outcome === "favorable"
    ? relative.moves
    : null;
}

/** Whether a move is good enough, held against the strongest one known. */
function isAccepted(
  line: JudgedLine,
  reference: JudgedLine,
  player: PlayerColor,
): boolean {
  const cost = costOf(line, reference, player);
  if (cost === null) return false;
  const mate = forcedMateFor(reference, player);
  if (mate !== null && mate <= TRAINING_POLICY.shortMateMoves) {
    return forcedMateFor(line, player) !== null;
  }
  return cost < TRAINING_POLICY.acceptedOutcomeCost;
}

export function gameLine(move: ReviewMove): JudgedLine {
  const { player, terminalOutcome } = move;
  const opponent = player === "white" ? "black" : "white";
  return {
    moveUci: move.uci,
    evaluation: move.evaluationAfter,
    ending: terminalOutcome && {
      reason: terminalOutcome.reason,
      winner:
        terminalOutcome.result === "draw"
          ? null
          : terminalOutcome.result === "win"
            ? player
            : opponent,
    },
    lineUci: [move.uci, ...(move.analysisAfter?.principalVariationUci ?? [])],
  };
}

function engineLine(candidate: EngineCandidate): JudgedLine {
  return {
    moveUci: candidate.moveUci,
    evaluation: candidate.evaluation,
    ending: null,
    lineUci: candidate.principalVariationUci,
  };
}

export function bestLine(move: ReviewMove): JudgedLine {
  const best = move.bestMoveUci ?? move.uci;
  return {
    moveUci: best,
    evaluation: move.evaluationBefore,
    ending: null,
    lineUci:
      move.principalVariationUci[0] === best
        ? move.principalVariationUci
        : [best],
  };
}

function judge(
  lines: Pick<AttemptJudgement, "attempt" | "reference" | "game">,
  player: PlayerColor,
  source: Pick<AttemptJudgement, "basis" | "depth">,
  firstChoice: string | null,
): AttemptJudgement {
  const { attempt, game, reference } = lines;
  const cost = costOf(attempt, reference, player);
  const gameCost = costOf(game, reference, player);
  const result = { ...lines, ...source, cost };
  if (cost === null) return { ...result, verdict: "inconclusive", grade: null };
  if (isAccepted(attempt, reference, player)) {
    const grade =
      attempt.ending?.winner === player
        ? "checkmate"
        : attempt.moveUci === firstChoice
          ? "first-choice"
          : cost <= TRAINING_POLICY.settledAcceptanceCost
            ? "equivalent"
            : "strong-alternative";
    return { ...result, verdict: "solved", grade };
  }
  const improved =
    gameCost !== null && gameCost - cost >= TRAINING_POLICY.acceptedOutcomeCost;
  return {
    ...result,
    verdict: improved ? "improved" : "rejected",
    grade: null,
  };
}

/**
 * Settles an answer from the rules and the finished review. Returns null when
 * that evidence is too thin to be fair, and a check should decide instead.
 */
export function judgeFromReview(input: {
  position: PracticePosition;
  attemptUci: string;
  /** Every game position up to and including the practice position. */
  earlierPositions: readonly string[];
}): AttemptJudgement | null {
  const { attemptUci } = input;
  const { move } = input.position;
  const played = applyUci(move.fenBefore, attemptUci);
  if (!played) {
    throw new RangeError("An answer must be a legal move in the position.");
  }
  const reference = bestLine(move);
  const game = gameLine(move);
  const depth = move.analysisBefore?.limit.achievedDepth ?? null;
  if (attemptUci === move.uci) {
    return {
      verdict: "repeated",
      grade: null,
      basis: "review",
      depth,
      cost: costOf(game, reference, move.player),
      attempt: game,
      reference,
      game,
    };
  }
  const ending = terminalStateOf(played.fen, input.earlierPositions);
  if (ending) {
    return judge(
      {
        attempt: {
          moveUci: attemptUci,
          evaluation: null,
          ending,
          lineUci: [attemptUci],
        },
        reference,
        game,
      },
      move.player,
      { basis: "rules", depth: null },
      move.bestMoveUci,
    );
  }
  const ranked = move.analysisBefore?.candidates?.find(
    ({ moveUci }) => moveUci === attemptUci,
  );
  const attempt =
    attemptUci === move.bestMoveUci ? reference : ranked && engineLine(ranked);
  if (!attempt) return null;
  const judgement = judge(
    { attempt, reference, game },
    move.player,
    { basis: "review", depth },
    move.bestMoveUci,
  );
  const settled =
    judgement.cost !== null &&
    (judgement.verdict === "solved"
      ? judgement.cost <= TRAINING_POLICY.settledAcceptanceCost
      : judgement.cost >= TRAINING_POLICY.settledRejectionCost);
  return settled ? judgement : null;
}

/** One bounded search that ranks only the moves being compared. */
export function attemptCheckRequest(
  { move }: PracticePosition,
  attemptUci: string,
): PositionAnalysisRequest & { searchMoves: string[] } {
  const searchMoves = [
    ...new Set([move.bestMoveUci ?? attemptUci, attemptUci, move.uci]),
  ];
  return {
    fen: move.fenBefore,
    limit: { kind: "depth", value: TRAINING_POLICY.checkDepth },
    candidateCount: searchMoves.length,
    searchMoves,
    independent: true,
  };
}

/** Settles an answer from its check, or returns null if that is incomplete. */
export function judgeFromCheck(input: {
  position: PracticePosition;
  attemptUci: string;
  analysis: PositionAnalysis;
}): AttemptJudgement | null {
  const { move } = input.position;
  const ranked = input.analysis.candidates ?? [];
  const lineFor = (moveUci: string) => {
    const candidate = ranked.find((entry) => entry.moveUci === moveUci);
    return candidate && engineLine(candidate);
  };
  const attempt = lineFor(input.attemptUci);
  const game = lineFor(move.uci);
  const { searchMoves } = attemptCheckRequest(input.position, input.attemptUci);
  if (!attempt || !game || !searchMoves.every(lineFor)) return null;
  const reference = engineLine(ranked[0]);
  const judgement = judge(
    { attempt, reference, game },
    move.player,
    { basis: "check", depth: input.analysis.limit.achievedDepth },
    move.bestMoveUci,
  );
  return judgement.verdict !== "solved" &&
    isAccepted(game, reference, move.player)
    ? { ...judgement, verdict: "disputed" }
    : judgement;
}

/** The best that can be said when no check is possible. */
export function judgeWithoutCheck(input: {
  position: PracticePosition;
  attemptUci: string;
}): AttemptJudgement {
  const { move } = input.position;
  const candidates = move.analysisBefore?.candidates ?? [];
  const ranked = candidates.find(({ moveUci }) => moveUci === input.attemptUci);
  const reference = bestLine(move);
  const judgement = judge(
    {
      attempt: ranked
        ? engineLine(ranked)
        : {
            moveUci: input.attemptUci,
            evaluation: null,
            ending: null,
            lineUci: [input.attemptUci],
          },
      reference,
      game: gameLine(move),
    },
    move.player,
    {
      basis: "review",
      depth: move.analysisBefore?.limit.achievedDepth ?? null,
    },
    move.bestMoveUci,
  );
  // Every move the review did not rank is worse than the last one it did.
  const lastRanked = candidates.at(RANKED_CANDIDATES - 1);
  const ruledOut =
    !ranked &&
    lastRanked !== undefined &&
    !isAccepted(engineLine(lastRanked), reference, move.player);
  return ruledOut ? { ...judgement, verdict: "rejected" } : judgement;
}
