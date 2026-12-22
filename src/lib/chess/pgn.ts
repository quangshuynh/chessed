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

/** Reads the leading tag section only, so comment text never poses as a tag. */
function leadingTag(pgn: string, name: string): string | undefined {
  TAG_PAIR.lastIndex = 0;
  for (
    let match = TAG_PAIR.exec(pgn);
    match !== null;
    match = TAG_PAIR.exec(pgn)
  ) {
    if (match[1] === name) return match[2].trim();
  }
  return undefined;
}

/**
 * Many variants open with legal standard moves, so replaying them succeeds and
 * would silently produce an analysis under the wrong rules.
 */
function assertStandardChess(pgn: string): void {
  const variant = leadingTag(pgn, "Variant");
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

export function parsePgnToReviewGame(rawPgn: string): ParsedReviewGame {
  const pgn = rawPgn.trim();

  if (!pgn) {
    throw new PgnParseError("PGN is empty.");
  }
  assertStandardChess(pgn);

  const parser = new Chess();

  try {
    parser.loadPgn(pgn, { strict: false });
  } catch {
    throw new PgnParseError("PGN could not be parsed.");
  }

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
