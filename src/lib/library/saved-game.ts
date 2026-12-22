import { parsePgnToReviewGame, readPgnTags } from "@/lib/chess/pgn";
import {
  TIME_CLASSES,
  timeClassOf,
  type TimeClass,
} from "@/lib/chess/time-control";
import type { ParsedReviewGame } from "@/lib/chess/types";
import { EVALUATION_TRACE_BOUND } from "@/lib/review/evaluation-graph";
import type { PlayerColor } from "@/lib/review/move-quality";
import type {
  ReviewSessionPayload,
  ReviewSource,
} from "@/lib/review/session-store";

import { identifyGame, publishedGameId, safeExternalUrl } from "./identity";

export const GAME_RESULTS = ["1-0", "0-1", "1/2-1/2", "*"] as const;
export type GameResult = (typeof GAME_RESULTS)[number];

export function winnerOf(result: GameResult): PlayerColor | null {
  if (result === "1-0") return "white";
  return result === "0-1" ? "black" : null;
}

export interface SavedPlayer {
  name: string;
  rating: number | null;
}

/** Headline numbers for one player, so a list never has to load evidence. */
export interface SavedPlayerReview {
  accuracy: number | null;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  misses: number;
  /** Moves worth practising under either preference, costliest first. */
  practicePlies: { mistakes: number[]; withInaccuracies: number[] };
}

export interface SavedReviewSummary {
  /** Cache identity of the evidence these numbers were derived from. */
  analysisKey: string;
  completedAt: string;
  /** Size of the evidence, or null once it is no longer on file. */
  evidenceBytes: number | null;
  /** Derivation versions; numbers from any other version are not shown. */
  summaryVersion: string;
  /** One plotted value per position, so a list can draw the whole game. */
  evaluationTrace: (number | null)[];
  white: SavedPlayerReview;
  black: SavedPlayerReview;
}

export interface SavedGame {
  id: string;
  contentKey: string;
  externalId: string | null;
  source: ReviewSource;
  url: string | null;
  pgn: string;
  white: SavedPlayer;
  black: SavedPlayer;
  result: GameResult;
  /** The side the user is studying, when known. */
  playerColor: PlayerColor | null;
  timeControl: string | null;
  timeClass: TimeClass | null;
  /** `YYYY-MM-DD`, shortened to the parts the PGN actually states. */
  playedOn: string | null;
  plyCount: number;
  startingFen: string;
  customStart: boolean;
  finalFen: string;
  importedAt: string;
  lastOpenedAt: string;
  favorite: boolean;
  review: SavedReviewSummary | null;
}

function knownTag(value: string | undefined): string | null {
  const text = value?.trim();
  return text && text !== "?" && text !== "-" ? text : null;
}

function ratingTag(value: string | undefined): number | null {
  const text = knownTag(value);
  return text && /^\d{1,4}$/.test(text) && Number(text) > 0
    ? Number(text)
    : null;
}

function partialDate(value: string | undefined): string | null {
  const match = /^(\d{4})[.\-/](\d{2}|\?\?)[.\-/](\d{2}|\?\?)$/.exec(
    value?.trim() ?? "",
  );
  if (!match) return null;
  const [, year, month, day] = match;
  if (!(Number(month) >= 1 && Number(month) <= 12)) return year;
  if (!(Number(day) >= 1 && Number(day) <= 31)) return `${year}-${month}`;
  return `${year}-${month}-${day}`;
}

function statedResult(tag: string | undefined): GameResult {
  return GAME_RESULTS.find((result) => result === tag?.trim()) ?? "*";
}

function gameResult(game: ParsedReviewGame): GameResult {
  const stated = statedResult(game.headers.Result);
  const last = game.moves.at(-1);
  if (stated !== "*" || !last?.isCheckmate) return stated;
  return last.color === "w" ? "1-0" : "0-1";
}

/** The searched Chess.com player is the only side a source can vouch for. */
function importedPlayerColor(
  payload: ReviewSessionPayload,
): PlayerColor | null {
  const { source, summary } = payload;
  if (source !== "chesscom" || !summary?.requestedUsername) return null;
  const requested = summary.requestedUsername.trim().toLowerCase();
  if (summary.black.trim().toLowerCase() === requested) return "black";
  if (summary.white.trim().toLowerCase() === requested) return "white";
  return null;
}

/** What an import says about its game before any move has been checked. */
export type ImportPreview = Pick<
  SavedGame,
  | "source"
  | "url"
  | "externalId"
  | "white"
  | "black"
  | "result"
  | "playerColor"
  | "timeControl"
  | "timeClass"
  | "playedOn"
>;

export function previewImport(
  payload: ReviewSessionPayload,
  tags = readPgnTags(payload.pgn),
): ImportPreview {
  const { summary } = payload;
  const timeControl =
    knownTag(summary?.timeControl) ?? knownTag(tags.TimeControl);
  return {
    source: payload.source,
    url: safeExternalUrl(summary?.url ?? tags.Link),
    externalId: publishedGameId(tags, summary?.url),
    white: {
      name: knownTag(summary?.white) ?? knownTag(tags.White) ?? "White",
      rating: summary?.whiteRating ?? ratingTag(tags.WhiteElo),
    },
    black: {
      name: knownTag(summary?.black) ?? knownTag(tags.Black) ?? "Black",
      rating: summary?.blackRating ?? ratingTag(tags.BlackElo),
    },
    result: statedResult(tags.Result),
    playerColor: importedPlayerColor(payload),
    timeControl,
    timeClass: timeClassOf({ timeControl, timeClass: summary?.timeClass }),
    playedOn:
      partialDate(tags.Date) ??
      partialDate(tags.UTCDate) ??
      partialDate(summary?.date?.slice(0, 10)),
  };
}

/** What the moves alone decide, whatever a record claims about them. */
function describeMoves(game: ParsedReviewGame) {
  const { headers } = game;
  return {
    pgn: game.pgn,
    plyCount: game.moves.length,
    startingFen: game.startingFen,
    customStart: headers.SetUp === "1" && Boolean(headers.FEN),
    finalFen: game.positions[game.positions.length - 1],
  };
}

export function createSavedGame(input: {
  payload: ReviewSessionPayload;
  game: ParsedReviewGame;
  now: string;
}): SavedGame {
  const { game, now, payload } = input;
  return {
    ...previewImport(payload, game.headers),
    ...identifyGame({ game, externalUrl: payload.summary?.url }),
    ...describeMoves(game),
    result: gameResult(game),
    importedAt: now,
    lastOpenedAt: now,
    favorite: false,
    review: null,
  };
}

function mergePlayer(saved: SavedPlayer, imported: SavedPlayer): SavedPlayer {
  return { name: saved.name, rating: saved.rating ?? imported.rating };
}

/** A second copy of a game completes the saved one without resetting it. */
export function mergeDuplicateImport(
  saved: SavedGame,
  imported: SavedGame,
): SavedGame {
  return {
    ...saved,
    source: saved.source === "chesscom" ? "chesscom" : imported.source,
    url: saved.url ?? imported.url,
    white: mergePlayer(saved.white, imported.white),
    black: mergePlayer(saved.black, imported.black),
    // Whoever was searched for last is whose side the user came to see.
    playerColor: imported.playerColor ?? saved.playerColor,
    timeControl: saved.timeControl ?? imported.timeControl,
    timeClass: saved.timeClass ?? imported.timeClass,
    playedOn: saved.playedOn ?? imported.playedOn,
    lastOpenedAt: imported.lastOpenedAt,
    favorite: saved.favorite || imported.favorite,
    review: saved.review ?? imported.review,
  };
}

type Check = (value: unknown) => boolean;
type Shape<T> = Record<keyof T, Check>;

const text: Check = (value) => typeof value === "string" && value.length > 0;
const flag: Check = (value) => typeof value === "boolean";
const count: Check = (value) => Number.isInteger(value) && Number(value) >= 0;
const timestamp: Check = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const oneOf =
  (values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);
const percentage: Check = (value) =>
  typeof value === "number" && value >= 0 && value <= 100;

function matches<T>(shape: Shape<T>): Check {
  const fields = Object.entries<Check>(shape);
  return (value) =>
    typeof value === "object" &&
    value !== null &&
    fields.every(([field, check]) =>
      check((value as Record<string, unknown>)[field]),
    );
}

const PLAYER_SHAPE: Shape<SavedPlayer> = {
  name: text,
  rating: nullable(count),
};

const plies: Check = (value) => Array.isArray(value) && value.every(count);

const PLAYER_REVIEW_SHAPE: Shape<SavedPlayerReview> = {
  accuracy: nullable(percentage),
  inaccuracies: count,
  mistakes: count,
  blunders: count,
  misses: count,
  practicePlies: matches<SavedPlayerReview["practicePlies"]>({
    mistakes: plies,
    withInaccuracies: plies,
  }),
};

const REVIEW_SHAPE: Shape<SavedReviewSummary> = {
  analysisKey: text,
  completedAt: timestamp,
  evidenceBytes: nullable(count),
  summaryVersion: text,
  evaluationTrace: (value) =>
    Array.isArray(value) &&
    value.every(
      (point) =>
        point === null ||
        (Number.isInteger(point) && Math.abs(point) <= EVALUATION_TRACE_BOUND),
    ),
  white: matches(PLAYER_REVIEW_SHAPE),
  black: matches(PLAYER_REVIEW_SHAPE),
};

const GAME_SHAPE: Shape<SavedGame> = {
  id: text,
  contentKey: text,
  externalId: nullable(text),
  source: oneOf(["chesscom", "manual-pgn"] satisfies ReviewSource[]),
  url: nullable(
    (value) => typeof value === "string" && safeExternalUrl(value) !== null,
  ),
  pgn: text,
  white: matches(PLAYER_SHAPE),
  black: matches(PLAYER_SHAPE),
  result: oneOf(GAME_RESULTS),
  playerColor: nullable(oneOf(["white", "black"])),
  timeControl: nullable(text),
  timeClass: nullable(oneOf(TIME_CLASSES)),
  playedOn: nullable(text),
  plyCount: count,
  startingFen: text,
  customStart: flag,
  finalFen: text,
  importedAt: timestamp,
  lastOpenedAt: timestamp,
  favorite: flag,
  review: nullable(matches(REVIEW_SHAPE)),
};

const isSavedGame = matches(GAME_SHAPE);

/**
 * Trusts nothing that comes back from the browser's storage: extensions, other
 * Chessed versions, and disk faults can all change it.
 */
export function parseSavedGame(value: unknown): SavedGame | null {
  if (isSavedGame(value)) return value as SavedGame;
  if (typeof value !== "object" || value === null) return null;
  // A summary can always be derived again, so losing one never costs the game.
  const withoutSummary = { ...value, review: null };
  return isSavedGame(withoutSummary) ? (withoutSummary as SavedGame) : null;
}

/**
 * Most of a record follows from its PGN, so a damaged one whose PGN still
 * produces the same identity is rebuilt instead of being lost. Whatever the
 * reader added to it stays, as far as it still makes sense.
 */
export function recoverSavedGame(
  value: unknown,
  now: string,
): SavedGame | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, pgn, url } = value as Partial<SavedGame>;
  if (typeof pgn !== "string") return null;
  try {
    const link = typeof url === "string" ? url : undefined;
    const game = parsePgnToReviewGame(pgn);
    const identity = identifyGame({ game, externalUrl: link });
    if (identity.id !== id) return null;
    const intact = Object.entries(value).filter(([field, entry]) =>
      GAME_SHAPE[field as keyof SavedGame]?.(entry),
    );
    return {
      ...createSavedGame({
        payload: { source: "manual-pgn", pgn, createdAt: now },
        game,
        now,
      }),
      url: safeExternalUrl(link ?? game.headers.Link),
      ...Object.fromEntries(intact),
      ...identity,
      ...describeMoves(game),
    };
  } catch {
    return null;
  }
}
