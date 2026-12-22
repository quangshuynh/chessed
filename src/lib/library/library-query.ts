import { TIME_CLASSES } from "@/lib/chess/time-control";
import type { PlayerColor } from "@/lib/review/move-quality";
import {
  practiceStateOf,
  type PracticeState,
} from "@/lib/training/practice-outcome";

import { isCurrentAnalysisKey } from "./analysis-profile";
import type { LibraryEntry } from "./game-library";
import { REVIEW_SUMMARY_VERSION } from "./saved-analysis";
import {
  winnerOf,
  type SavedGame,
  type SavedReviewSummary,
} from "./saved-game";
import type { SavedPractice } from "./saved-practice";

/** Everything a library can be narrowed or ordered by, in display order. */
export const LIBRARY_CHOICES = {
  side: ["any", "white", "black"],
  result: ["any", "won", "lost", "drawn", "unfinished"],
  timeClass: ["any", ...TIME_CLASSES],
  review: ["any", "reviewed", "unreviewed", "practice"],
  sort: [
    "opened",
    "added",
    "played-newest",
    "played-oldest",
    "practice-most",
    "accuracy-lowest",
    "player",
  ],
} as const;

type LibraryChoices = {
  [
    Name in keyof typeof LIBRARY_CHOICES
  ]: (typeof LIBRARY_CHOICES)[Name][number];
};

export interface LibraryQuery extends LibraryChoices {
  player: string;
  /** Inclusive `YYYY-MM-DD` bounds; empty means open. */
  playedFrom: string;
  playedTo: string;
  favoritesOnly: boolean;
}

export const DEFAULT_LIBRARY_QUERY: LibraryQuery = {
  player: "",
  side: "any",
  result: "any",
  timeClass: "any",
  review: "any",
  playedFrom: "",
  playedTo: "",
  favoritesOnly: false,
  sort: "opened",
};

function oneOf<T extends string>(
  options: readonly T[],
  value: unknown,
  fallback: T,
): T {
  return options.find((option) => option === value) ?? fallback;
}

/** Reads a stored query, giving up only the parts that make no sense. */
export function parseLibraryQuery(value: unknown): LibraryQuery {
  const stored = (value ?? {}) as Partial<Record<keyof LibraryQuery, unknown>>;
  const { result, review, side, sort, timeClass } = LIBRARY_CHOICES;
  const day = (bound: unknown) =>
    typeof bound === "string" && /^\d{4}-\d{2}-\d{2}$/.test(bound) ? bound : "";
  return {
    player: typeof stored.player === "string" ? stored.player : "",
    side: oneOf(side, stored.side, "any"),
    result: oneOf(result, stored.result, "any"),
    timeClass: oneOf(timeClass, stored.timeClass, "any"),
    review: oneOf(review, stored.review, "any"),
    playedFrom: day(stored.playedFrom),
    playedTo: day(stored.playedTo),
    favoritesOnly: stored.favoritesOnly === true,
    sort: oneOf(sort, stored.sort, DEFAULT_LIBRARY_QUERY.sort),
  };
}

/** How many conditions narrow the list. An order narrows nothing. */
export function countFilters(query: LibraryQuery): number {
  return (Object.keys(DEFAULT_LIBRARY_QUERY) as (keyof LibraryQuery)[]).filter(
    (field) =>
      field !== "sort" &&
      String(query[field]).trim() !== String(DEFAULT_LIBRARY_QUERY[field]),
  ).length;
}

export type ReviewStatus = "reviewed" | "none" | "outdated" | "evicted";

export function reviewStatus(
  game: Pick<SavedGame, "contentKey" | "review">,
): ReviewStatus {
  if (!game.review) return "none";
  if (!isCurrentAnalysisKey(game.contentKey, game.review.analysisKey)) {
    return "outdated";
  }
  return game.review.evidenceBytes === null ? "evicted" : "reviewed";
}

/** The saved numbers, unless other versions of Chessed produced them. */
export function currentSummary(
  game: Pick<SavedGame, "contentKey" | "review">,
): SavedReviewSummary | null {
  return game.review &&
    game.review.summaryVersion === REVIEW_SUMMARY_VERSION &&
    isCurrentAnalysisKey(game.contentKey, game.review.analysisKey)
    ? game.review
    : null;
}

export interface PracticeProgress {
  total: number;
  solved: number;
  remaining: number;
}

export function progressThrough(
  plies: readonly number[],
  practice: Pick<SavedPractice, "outcomes"> | null,
): PracticeProgress {
  const count = (state: PracticeState) =>
    plies.filter((ply) => practiceStateOf(practice?.outcomes, ply) === state)
      .length;
  const solved = count("solved");
  const remaining = count("open");
  return { total: solved + remaining, solved, remaining };
}

export interface PracticeScope {
  /** Follows the preference of the same name; off unless asked for. */
  includeInaccuracies?: boolean;
}

/** Plies one player can practice, or null without a review to rely on. */
export function practicePlies(
  game: Pick<SavedGame, "contentKey" | "review">,
  side: PlayerColor,
  { includeInaccuracies = false }: PracticeScope = {},
): readonly number[] | null {
  const plies = currentSummary(game)?.[side].practicePlies;
  if (!plies) return null;
  return includeInaccuracies ? plies.withInaccuracies : plies.mistakes;
}

export function practiceProgress(
  entry: Pick<LibraryEntry, "game" | "practice">,
  side: PlayerColor,
  scope?: PracticeScope,
): PracticeProgress | null {
  const plies = practicePlies(entry.game, side, scope);
  return plies && progressThrough(plies, entry.practice[side]);
}

/**
 * Whose side the user is asking about: the player they searched for, otherwise
 * their own. Without either, nobody can say who won or lost.
 */
export function perspectiveOf(
  game: Pick<SavedGame, "white" | "black" | "playerColor">,
  player: string,
): PlayerColor | null {
  const search = player.trim().toLowerCase();
  if (search) {
    const white = game.white.name.toLowerCase().includes(search);
    const black = game.black.name.toLowerCase().includes(search);
    if (white !== black) return white ? "white" : "black";
  }
  return game.playerColor;
}

function matchesPlayer(game: SavedGame, player: string): boolean {
  const search = player.trim().toLowerCase();
  return [game.white, game.black].some(({ name }) =>
    name.toLowerCase().includes(search),
  );
}

function matchesResult(
  game: SavedGame,
  side: PlayerColor | null,
  result: LibraryQuery["result"],
): boolean {
  if (result === "any") return true;
  if (result === "drawn") return game.result === "1/2-1/2";
  if (result === "unfinished") return game.result === "*";
  if (!side) return false;
  const winner = winnerOf(game.result);
  return winner !== null && (winner === side) === (result === "won");
}

function matchesDates(game: SavedGame, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!game.playedOn) return false;
  // A partial date covers every day it could stand for.
  const known = game.playedOn.length - "YYYY".length;
  const earliest = game.playedOn + "-01-01".slice(known);
  const latest = game.playedOn + "-12-31".slice(known);
  return (!from || latest >= from) && (!to || earliest <= to);
}

function remainingPractice(
  entry: LibraryEntry,
  side: PlayerColor | null,
  scope: PracticeScope,
): number {
  const sides: PlayerColor[] = side ? [side] : ["white", "black"];
  return sides.reduce(
    (total, color) =>
      total + (practiceProgress(entry, color, scope)?.remaining ?? 0),
    0,
  );
}

function matchesReview(
  entry: LibraryEntry,
  side: PlayerColor | null,
  review: LibraryQuery["review"],
  scope: PracticeScope,
): boolean {
  if (review === "any") return true;
  if (review === "practice") return remainingPractice(entry, side, scope) > 0;
  return (reviewStatus(entry.game) === "reviewed") === (review === "reviewed");
}

function accuracyOf(
  entry: LibraryEntry,
  side: PlayerColor | null,
): number | null {
  const summary = currentSummary(entry.game);
  if (!summary) return null;
  if (side) return summary[side].accuracy;
  const known = [summary.white.accuracy, summary.black.accuracy].filter(
    (value) => value !== null,
  );
  return known.length > 0 ? Math.min(...known) : null;
}

/** Orders by a key and keeps entries without one at the end. */
function byKey<T extends string | number>(
  key: (entry: LibraryEntry) => T | null,
  direction: 1 | -1,
): (left: LibraryEntry, right: LibraryEntry) => number {
  return (left, right) => {
    const a = key(left);
    const b = key(right);
    if (a === null || b === null) {
      return Number(a === null) - Number(b === null);
    }
    return a === b ? 0 : a < b ? -direction : direction;
  };
}

function comparator(
  query: LibraryQuery,
  scope: PracticeScope,
): (left: LibraryEntry, right: LibraryEntry) => number {
  const side = ({ game }: LibraryEntry) => perspectiveOf(game, query.player);
  switch (query.sort) {
    case "opened":
      return byKey(({ game }) => game.lastOpenedAt, -1);
    case "added":
      return byKey(({ game }) => game.importedAt, -1);
    case "played-newest":
      return byKey(({ game }) => game.playedOn, -1);
    case "played-oldest":
      return byKey(({ game }) => game.playedOn, 1);
    case "practice-most":
      return byKey((entry) => remainingPractice(entry, side(entry), scope), -1);
    case "accuracy-lowest":
      return byKey((entry) => accuracyOf(entry, side(entry)), 1);
    case "player":
      return byKey(
        ({ game }) =>
          `${game.white.name}\n${game.black.name}`.toLocaleLowerCase(),
        1,
      );
  }
}

export function filterLibrary(
  entries: readonly LibraryEntry[],
  query: LibraryQuery,
  scope: PracticeScope = {},
): LibraryEntry[] {
  return entries
    .filter((entry) => {
      const { game } = entry;
      const side = perspectiveOf(game, query.player);
      return (
        matchesPlayer(game, query.player) &&
        (query.side === "any" || side === query.side) &&
        matchesResult(game, side, query.result) &&
        (query.timeClass === "any" || game.timeClass === query.timeClass) &&
        matchesDates(game, query.playedFrom, query.playedTo) &&
        matchesReview(entry, side, query.review, scope) &&
        (!query.favoritesOnly || game.favorite)
      );
    })
    .sort(comparator(query, scope));
}

/**
 * How many games a color or a result leaves out for no other reason than that
 * nobody can say which of the two players is meant.
 */
export function countWithoutSide(
  entries: readonly LibraryEntry[],
  query: LibraryQuery,
  scope: PracticeScope = {},
): number {
  const decided = query.result === "won" || query.result === "lost";
  if (query.side === "any" && !decided) return 0;
  const others = filterLibrary(
    entries,
    { ...query, side: "any", result: decided ? "any" : query.result },
    scope,
  );
  return others.filter(
    ({ game }) =>
      !perspectiveOf(game, query.player) &&
      (!decided || winnerOf(game.result) !== null),
  ).length;
}

/** Whoever's Chess.com games were opened last, usually the reader. */
export function lastImportedPlayer(
  entries: readonly LibraryEntry[],
): string | null {
  let last: SavedGame | null = null;
  for (const { game } of entries) {
    if (
      game.source === "chesscom" &&
      game.playerColor &&
      (!last || game.lastOpenedAt > last.lastOpenedAt)
    ) {
      last = game;
    }
  }
  return last?.playerColor ? last[last.playerColor].name : null;
}
