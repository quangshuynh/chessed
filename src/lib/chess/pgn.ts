import { Chess, type Move } from "chess.js";

import type { ParsedMove, ParsedReviewGame } from "@/lib/chess/types";

const DEFAULT_STARTING_FEN = new Chess().fen();

export class PgnParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PgnParseError";
  }
}

/** The PGN declares rules that Chessed's legality and engine do not follow. */
export class UnsupportedVariantError extends PgnParseError {
  constructor(readonly variant: string) {
    super(`This game is ${variant}. Chessed reviews standard chess only.`);
    this.name = "UnsupportedVariantError";
  }
}

/** The PGN asks for a move that its position does not allow. */
export class IllegalMoveError extends PgnParseError {
  constructor(readonly move: string) {
    super(`${move} is not a legal move where this game plays it.`);
    this.name = "IllegalMoveError";
  }
}

/** Far beyond any annotated game; whole collections get split up before. */
export const MAX_GAME_LENGTH = 500_000;

const STANDARD_VARIANT_NAMES = new Set([
  "",
  "?",
  "-",
  "standard",
  "chess",
  "normal",
  // Lichess labels standard chess from a custom position this way.
  "from position",
]);
const TAG_PAIR = /\s*\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/y;

/**
 * What a PGN says about its game, without checking a single move. Reads the
 * leading tag section only, so comment text never poses as a tag.
 */
export function readPgnTags(pgn: string): Record<string, string> {
  const tags: Record<string, string> = {};
  const text = pgn.trimStart();
  TAG_PAIR.lastIndex = 0;
  for (
    let match = TAG_PAIR.exec(text);
    match !== null;
    match = TAG_PAIR.exec(text)
  ) {
    tags[match[1]] = match[2].replace(/\\(["\\])/g, "$1");
  }
  return tags;
}

/**
 * Many variants open with legal standard moves, so replaying them succeeds and
 * would silently produce an analysis under the wrong rules.
 */
function assertStandardChess(pgn: string): void {
  const variant = readPgnTags(pgn).Variant?.trim();
  if (variant && !STANDARD_VARIANT_NAMES.has(variant.toLowerCase())) {
    throw new UnsupportedVariantError(variant);
  }
}

function getStartingFen(headers: Record<string, string>): string {
  if (headers.SetUp === "1" && headers.FEN) {
    return headers.FEN;
  }

  return DEFAULT_STARTING_FEN;
}

function toParsedMove(
  move: Move,
  ply: number,
  resultingPosition: Chess,
): ParsedMove {
  return {
    ply,
    color: move.color,
    san: move.san,
    from: move.from,
    to: move.to,
    uci: `${move.from}${move.to}${move.promotion ?? ""}`,
    isCapture: move.isCapture() || move.isEnPassant(),
    isCheck: resultingPosition.inCheck(),
    isCheckmate: resultingPosition.isCheckmate(),
  };
}

/** Lets chess.js replay the game, and explains why when it cannot. */
function loadGame(pgn: string): Chess {
  if (!pgn) {
    throw new PgnParseError("There is no game in this text.");
  }
  if (pgn.length > MAX_GAME_LENGTH) {
    throw new PgnParseError("This text is too long to be a single game.");
  }
  assertStandardChess(pgn);

  const parser = new Chess();
  try {
    parser.loadPgn(pgn, { strict: false });
  } catch (error) {
    const illegal =
      error instanceof Error &&
      /^Invalid move in PGN: (.+)$/.exec(error.message);
    throw illegal
      ? new IllegalMoveError(illegal[1])
      : new PgnParseError("This text is not a PGN that Chessed can read.");
  }
  return parser;
}

/** Where a game ended, or null when it cannot be replayed. */
export function finalPosition(pgn: string): {
  fen: string;
  lastMove: { from: string; to: string } | null;
} | null {
  try {
    const game = loadGame(pgn.trim());
    const fen = game.fen();
    // Taking back one move is far cheaper than describing all of them.
    const last = game.undo();
    return { fen, lastMove: last && { from: last.from, to: last.to } };
  } catch {
    return null;
  }
}

export function parsePgnToReviewGame(rawPgn: string): ParsedReviewGame {
  const pgn = rawPgn.trim();
  const parser = loadGame(pgn);
  const headers = parser.getHeaders() as Record<string, string>;
  const startingFen = getStartingFen(headers);
  const verboseMoves = parser.history({ verbose: true });

  const replay =
    startingFen === DEFAULT_STARTING_FEN ? new Chess() : new Chess(startingFen);

  const positions = [startingFen];
  const moves: ParsedMove[] = [];

  verboseMoves.forEach((move, index) => {
    replay.move(move);
    positions.push(replay.fen());
    moves.push(toParsedMove(move, index + 1, replay));
  });

  return {
    pgn,
    headers,
    startingFen,
    positions,
    moves,
  };
}
