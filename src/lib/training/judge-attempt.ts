import { applyUci } from "@/lib/chess/board-moves";
import { terminalStateOf } from "@/lib/chess/terminal";
import type {
  PositionAnalysis,
  PositionAnalysisRequest,
} from "@/lib/review/interfaces";
import type { PlayerColor } from "@/lib/review/move-quality";

import {
  bestLine,
  costOf,
  engineLine,
  forcedMateFor,
  gameLine,
  isClearlyTooLittle,
  isGoodEnough,
  isWorthFinding,
  type JudgedLine,
} from "./judged-line";
import { TRAINING_POLICY } from "./policy";
import type { PracticePosition } from "./practice-positions";

/** Candidates the review ranks per position; see `REVIEW_SEARCH_PLAN`. */
const RANKED_CANDIDATES = 3;

export type AttemptVerdict =
  /** Good enough; see `isGoodEnough`. */
  | "solved"
  /** Clearly better than the game move, but still gives too much away. */
  | "improved"
  /** The very move played in the game. */
  | "repeated"
  | "rejected"
  /** On a deeper look the position holds nothing worth finding. */
  | "disputed"
  /** Nothing available can tell; never held against the player. */
  | "inconclusive";

/** Why a solved position counts as solved. */
export type AttemptGrade =
  | "checkmate"
  | "first-choice"
  /** The check rates it above the review's first choice. */
  | "stronger"
  | "equivalent"
  /** Forces mate too, only later. */
  | "slower-mate"
  | "strong-alternative"
  /** Gives something away, but not the win. */
  | "still-winning";

export interface AttemptJudgement {
  verdict: AttemptVerdict;
  grade: AttemptGrade | null;
  /** The rules, the finished review, or a new check of this answer. */
  basis: "rules" | "review" | "check";
  /** Search depth behind the decision, or null when the rules decided. */
  depth: number | null;
  /** Outcome expectation given up against the strongest move, when known. */
  cost: number | null;
  attempt: JudgedLine;
  /** The review's first choice. */
  best: JudgedLine;
  /** The strongest move in the evidence that decided. */
  strongest: JudgedLine;
  game: JudgedLine;
}

type ComparedLines = Pick<
  AttemptJudgement,
  "attempt" | "best" | "game" | "strongest"
>;

function gradeOf(
  { attempt, best, strongest }: ComparedLines,
  player: PlayerColor,
): AttemptGrade {
  if (attempt.ending?.winner === player) return "checkmate";
  if (attempt.moveUci === best.moveUci) return "first-choice";
  const mate = forcedMateFor(attempt, player);
  const bestMate = forcedMateFor(best, player);
  const bothMate = mate !== null && bestMate !== null;
  const lead = costOf(best, attempt, player) ?? 0;
  if (
    attempt.moveUci === strongest.moveUci &&
    (lead > TRAINING_POLICY.settledAcceptanceCost ||
      (bothMate && mate < bestMate))
  ) {
    return "stronger";
  }
  if (bothMate && mate > bestMate) return "slower-mate";
  const cost = costOf(attempt, strongest, player) ?? 0;
  if (cost <= TRAINING_POLICY.settledAcceptanceCost) return "equivalent";
  return cost < TRAINING_POLICY.acceptedOutcomeCost
    ? "strong-alternative"
    : "still-winning";
}

function judge(
  lines: ComparedLines,
  player: PlayerColor,
  source: Pick<AttemptJudgement, "basis" | "depth">,
): AttemptJudgement {
  const { attempt, game, strongest } = lines;
  const cost = costOf(attempt, strongest, player);
  const result = { ...lines, ...source, cost };
  if (cost === null) return { ...result, verdict: "inconclusive", grade: null };
  if (isGoodEnough(attempt, strongest, player)) {
    return { ...result, verdict: "solved", grade: gradeOf(lines, player) };
  }
  const gameCost = costOf(game, strongest, player);
  const improved =
    gameCost !== null && gameCost - cost >= TRAINING_POLICY.acceptedOutcomeCost;
  return {
    ...result,
    verdict: improved ? "improved" : "rejected",
    grade: null,
  };
}

/** What the finished review knows about a position's lines. */
function reviewLines({ move }: PracticePosition, attemptUci: string) {
  const best = bestLine(move);
  const depth = move.analysisBefore?.limit.achievedDepth ?? null;
  const candidates = (move.analysisBefore?.candidates ?? []).map((candidate) =>
    engineLine(candidate, depth),
  );
  return {
    best,
    strongest: best,
    game: gameLine(move),
    depth,
    candidates,
    attempt:
      attemptUci === best.moveUci
        ? best
        : candidates.find(({ moveUci }) => moveUci === attemptUci),
  };
}

const unseenLine = (moveUci: string): JudgedLine => ({
  moveUci,
  evaluation: null,
  depth: null,
  ending: null,
  lineUci: [moveUci],
});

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
  const { attemptUci, position } = input;
  const { move } = position;
  const { player } = move;
  const played = applyUci(move.fenBefore, attemptUci);
  if (!played) {
    throw new RangeError("An answer must be a legal move in the position.");
  }
  const { attempt, best, depth, game, strongest } = reviewLines(
    position,
    attemptUci,
  );
  if (attemptUci === move.uci) {
    return {
      verdict: "repeated",
      grade: null,
      basis: "review",
      depth,
      cost: costOf(game, strongest, player),
      attempt: game,
      best,
      strongest,
      game,
    };
  }
  const ending = terminalStateOf(played.fen, input.earlierPositions);
  if (ending) {
    return judge(
      { attempt: { ...unseenLine(attemptUci), ending }, best, game, strongest },
      player,
      { basis: "rules", depth: null },
    );
  }
  if (!attempt) return null;
  const judgement = judge({ attempt, best, game, strongest }, player, {
    basis: "review",
    depth,
  });
  const settled =
    judgement.verdict === "solved"
      ? judgement.cost !== null &&
        judgement.cost <= TRAINING_POLICY.settledAcceptanceCost
      : isClearlyTooLittle(attempt, strongest, player);
  return settled ? judgement : null;
}

/** One bounded search that ranks only the moves being compared. */
export function attemptCheckRequest(
  { move }: PracticePosition,
  attemptUci: string,
): PositionAnalysisRequest & { searchMoves: string[] } {
  const searchMoves = [
    ...new Set([bestLine(move).moveUci, attemptUci, move.uci]),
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
  const depth = input.analysis.limit.achievedDepth;
  const ranked = (input.analysis.candidates ?? []).map((candidate) =>
    engineLine(candidate, depth),
  );
  const lineFor = (wanted: string) =>
    ranked.find(({ moveUci }) => moveUci === wanted);
  const attempt = lineFor(input.attemptUci);
  const best = lineFor(bestLine(move).moveUci);
  const game = lineFor(move.uci);
  if (!attempt || !best || !game) return null;
  const strongest = ranked[0];
  const judgement = judge({ attempt, best, game, strongest }, move.player, {
    basis: "check",
    depth,
  });
  return isWorthFinding(strongest, game, move.player)
    ? judgement
    : { ...judgement, verdict: "disputed", grade: null };
}

/**
 * The best that can be said when no check is possible: whatever the review
 * alone cannot settle stays open instead of counting against the player.
 */
export function judgeWithoutCheck(input: {
  position: PracticePosition;
  attemptUci: string;
}): AttemptJudgement {
  const { player } = input.position.move;
  const { attempt, best, candidates, depth, game, strongest } = reviewLines(
    input.position,
    input.attemptUci,
  );
  const judgement = judge(
    {
      attempt: attempt ?? unseenLine(input.attemptUci),
      best,
      game,
      strongest,
    },
    player,
    { basis: "review", depth },
  );
  if (judgement.verdict === "solved") return judgement;
  // Every move the review did not rank is worse than the last one it did.
  const atMost = attempt ?? candidates.at(RANKED_CANDIDATES - 1);
  if (!atMost || !isClearlyTooLittle(atMost, strongest, player)) {
    return { ...judgement, verdict: "inconclusive" };
  }
  return attempt ? judgement : { ...judgement, verdict: "rejected" };
}
