import { scoreMoveAccuracy } from "@/lib/review/accuracy";
import { ORDINARY_CLASSIFICATION_THRESHOLDS } from "@/lib/review/classification";
import { formatGraphPositionLabel } from "@/lib/review/evaluation-graph";
import type { ReviewMove, WholeGameReview } from "@/lib/review/game-review";
import {
  explanationReason,
  toPositionState,
  type ExplanationReason,
} from "@/lib/review/move-explanation";
import type { PlayerColor } from "@/lib/review/move-quality";
import { shownLabel, type ShownLabel } from "@/lib/review/shown-label";

/**
 * What a finished review says about the game as a whole.
 *
 * Everything here is read off evidence the review already holds. It adds no
 * score, runs no engine, and splits the game into no phases: a moment matters
 * because of what one move cost, not because of when it was played.
 */
export const GAME_SUMMARY_VERSION = "chessed-summary-v1";

/** More than a handful of moments stops being a summary. */
export const KEY_MOMENT_LIMIT = 5;

/** The side a position clearly favors, or "level" when it favors neither. */
export type GameBalance = PlayerColor | "level";

export interface KeyMoment {
  move: ReviewMove;
  /** Conventional notation, such as `17... Qd7`. */
  label: string;
  /** Outcome expectation the move gave up, from 0 to 1. */
  cost: number;
  before: GameBalance;
  after: GameBalance;
  /** The move changed which side the position clearly favored. */
  turningPoint: boolean;
  /** The winner gained a clear advantage here and never lost it again. */
  decisive: boolean;
}

export type MistakeTheme =
  | "allowed-mate"
  | "missed-mate"
  | "lost-material"
  | "missed-material"
  | "missed-forcing-line"
  | "gave-ground";

/** How often a player's moves were shown under each of these labels. */
export interface MistakeCounts {
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  misses: number;
}

export interface PlayerSummary extends MistakeCounts {
  /** Mistakes, blunders, and misses by what the evidence shows, most first. */
  themes: { theme: MistakeTheme; plies: number[] }[];
}

export interface GameSummary {
  /** The costliest key moments, in game order. */
  moments: KeyMoment[];
  finalBalance: GameBalance | null;
  players: Record<PlayerColor, PlayerSummary>;
}

const OPPONENT: Record<PlayerColor, PlayerColor> = {
  white: "black",
  black: "white",
};

function balanceBefore(move: ReviewMove): GameBalance | null {
  const state = toPositionState(move.playerEvaluationBefore);
  if (!state) return null;
  switch (state) {
    case "clear-advantage":
    case "winning":
    case "forced-mate-for":
      return move.player;
    case "clear-disadvantage":
    case "losing":
    case "forced-mate-against":
      return OPPONENT[move.player];
    default:
      return "level";
  }
}

function balanceAfter(move: ReviewMove): GameBalance | null {
  const outcome = move.playerOutcomeAfter;
  if (!outcome) return null;
  if (outcome.kind === "engine") {
    return balanceBefore({
      ...move,
      playerEvaluationBefore: outcome.evaluation,
    });
  }
  if (outcome.result === "draw") return "level";
  return outcome.result === "win" ? move.player : OPPONENT[move.player];
}

function keyMoments(
  moves: readonly ReviewMove[],
  winner: PlayerColor | null,
): KeyMoment[] {
  const balances = moves.map(balanceAfter);
  /** The winner stays clearly better from this position to the end. */
  const heldFrom = (index: number) =>
    winner !== null &&
    balances.slice(index).every((balance) => balance === winner);

  return moves.flatMap((move, index): KeyMoment[] => {
    const accuracy = scoreMoveAccuracy(move);
    const before = balanceBefore(move);
    const after = balances[index];
    // The engine's own first choice can lose expectation too, when the search
    // before it was too hopeful. That says nothing about the move.
    if (
      move.playedBestMove === true ||
      accuracy.status !== "scored" ||
      accuracy.outcomeDrop <
        ORDINARY_CLASSIFICATION_THRESHOLDS.mistakeMinimumOutcomeDrop ||
      !before ||
      !after
    ) {
      return [];
    }
    return [
      {
        move,
        label: formatGraphPositionLabel(move.moveNumber, move.player, move.san),
        cost: accuracy.outcomeDrop,
        before,
        after,
        turningPoint: before !== after,
        decisive: before !== after && heldFrom(index),
      },
    ];
  });
}

function costliest(moments: readonly KeyMoment[]): KeyMoment[] {
  return [...moments]
    .sort(
      (left, right) =>
        Number(right.decisive) - Number(left.decisive) ||
        right.cost - left.cost,
    )
    .slice(0, KEY_MOMENT_LIMIT)
    .sort((left, right) => left.move.ply - right.move.ply);
}

const THEMES: Partial<Record<ExplanationReason, MistakeTheme>> = {
  "allowed-mate": "allowed-mate",
  "terminal-loss": "allowed-mate",
  "missed-mate": "missed-mate",
  "lost-material": "lost-material",
  "missed-material-win": "missed-material",
  "missed-forcing-resource": "missed-forcing-line",
};

/** The one thing the evidence supports saying about a flagged move. */
export function mistakeTheme(move: ReviewMove): MistakeTheme {
  return THEMES[explanationReason(move)] ?? "gave-ground";
}

/** Counts moves by theme, most common first and otherwise in game order. */
export function groupByTheme(
  moves: readonly ReviewMove[],
): { theme: MistakeTheme; plies: number[] }[] {
  const themes = new Map<MistakeTheme, number[]>();
  for (const move of moves) {
    const theme = mistakeTheme(move);
    themes.set(theme, [...(themes.get(theme) ?? []), move.ply]);
  }
  return [...themes]
    .map(([theme, plies]) => ({ theme, plies }))
    .sort((left, right) => right.plies.length - left.plies.length);
}

export function countMistakes(
  moves: readonly ReviewMove[],
  player: PlayerColor,
): MistakeCounts {
  const labels = moves.filter((move) => move.player === player).map(shownLabel);
  const count = (label: ShownLabel) =>
    labels.filter((shown) => shown === label).length;
  return {
    inaccuracies: count("inaccuracy"),
    mistakes: count("mistake"),
    blunders: count("blunder"),
    misses: count("miss"),
  };
}

const FLAGGED: ReadonlySet<ShownLabel | null> = new Set([
  "mistake",
  "blunder",
  "miss",
]);

function summarizePlayer(
  moves: readonly ReviewMove[],
  player: PlayerColor,
): PlayerSummary {
  return {
    ...countMistakes(moves, player),
    themes: groupByTheme(
      moves.filter(
        (move) => move.player === player && FLAGGED.has(shownLabel(move)),
      ),
    ),
  };
}

export function summarizeGame(
  review: Pick<WholeGameReview, "moves">,
  winner: PlayerColor | null,
): GameSummary {
  const { moves } = review;
  const last = moves.at(-1);
  return {
    moments: costliest(keyMoments(moves, winner)),
    finalBalance: last ? balanceAfter(last) : null,
    players: {
      white: summarizePlayer(moves, "white"),
      black: summarizePlayer(moves, "black"),
    },
  };
}

const SIDE_NAMES: Record<PlayerColor, string> = {
  white: "White",
  black: "Black",
};

function sideName(balance: GameBalance, neither: string): string {
  return balance === "level" ? neither : SIDE_NAMES[balance];
}

/** Says how the move changed the game, using the review's own position bands. */
export function describeKeyMoment(moment: KeyMoment): string {
  const { after, before, decisive, move, turningPoint } = moment;
  const wasBetter = `${sideName(before, "Neither side")} was clearly better`;
  if (decisive) {
    return `This decided the game. ${wasBetter} before it, and ${sideName(after, "neither side")} was from here on.`;
  }
  if (turningPoint) {
    return `${wasBetter}. After this, ${sideName(after, "neither side")} was.`;
  }
  if (before === "level") {
    return `Neither side was clearly better before or after, but the balance tipped toward ${SIDE_NAMES[OPPONENT[move.player]]}.`;
  }
  return before === move.player
    ? `${wasBetter} and stayed so, but gave part of it back.`
    : `${SIDE_NAMES[before]} was already clearly better, and this made it worse for ${SIDE_NAMES[move.player]}.`;
}

/** What the review rests on, so its limits are never a guess. */
export function describeEvidence(
  review: Pick<WholeGameReview, "provenance">,
): string[] {
  const {
    achievedDepthRange: depth,
    analyzedPositionCount: analyzed,
    engines,
    terminalPositionCount: terminal,
    unavailablePositionCount: unavailable,
  } = review.provenance;
  const engine = engines.map(({ name }) => name).join(" and ");
  const positions = (count: number) =>
    `${count} position${count === 1 ? "" : "s"}`;
  const statements: string[] = [];
  if (analyzed > 0 && depth) {
    statements.push(
      `${engine || "The engine"} searched ${positions(analyzed)} to ${
        depth.minimum === depth.maximum
          ? `depth ${depth.minimum}`
          : `depths between ${depth.minimum} and ${depth.maximum}`
      }.`,
    );
  }
  if (terminal > 0) {
    statements.push(
      "The final position ended the game by rule and needed no engine.",
    );
  }
  if (unavailable > 0) {
    statements.push(
      `${positions(unavailable)} ${
        unavailable === 1 ? "has" : "have"
      } no engine evidence and ${unavailable === 1 ? "was" : "were"} left out.`,
    );
  }
  return statements;
}
