import { Chess, type Move, type Square } from "chess.js";

export type PromotionPiece = "q" | "r" | "b" | "n";

export interface BoardMove {
  from: string;
  to: string;
  uci: string;
  san: string;
  promotion: PromotionPiece | null;
  captures: boolean;
  /** The position after the move. */
  fen: string;
}

export interface PositionStatus {
  turn: "white" | "black";
  /** Square of a king in check. */
  check: string | null;
  ended: "checkmate" | "stalemate" | null;
}

function load(fen: string): Chess | null {
  try {
    return new Chess(fen);
  } catch {
    return null;
  }
}

function toBoardMove(move: Move): BoardMove {
  return {
    from: move.from,
    to: move.to,
    uci: move.lan,
    san: move.san,
    promotion: (move.promotion as PromotionPiece | undefined) ?? null,
    captures: move.isCapture() || move.isEnPassant(),
    fen: move.after,
  };
}

export function legalMovesFrom(fen: string, square: string): BoardMove[] {
  const chess = load(fen);
  if (!chess) return [];
  return chess
    .moves({ square: square as Square, verbose: true })
    .map(toBoardMove);
}

/** Every legal move, grouped by the square it starts from. */
export function legalMovesBySquare(
  fen: string,
): ReadonlyMap<string, readonly BoardMove[]> {
  const bySquare = new Map<string, BoardMove[]>();
  for (const move of load(fen)?.moves({ verbose: true }) ?? []) {
    const known = bySquare.get(move.from);
    if (known) known.push(toBoardMove(move));
    else bySquare.set(move.from, [toBoardMove(move)]);
  }
  return bySquare;
}

/** Plays one exact move, or returns null when the rules do not allow it. */
export function applyUci(fen: string, uci: string): BoardMove | null {
  const move = legalMovesFrom(fen, uci.slice(0, 2)).find(
    (candidate) => candidate.uci === uci,
  );
  return move ?? null;
}

/** Leaves only what tells moves apart: no `x`, `=`, `-`, `+`, `#`, or `!?`. */
function simplify(text: string): string {
  return text.replace(/[-x=+#!?\s]/g, "");
}

/** Every simplified way to write a move down. */
function spellings({ from, lan, piece, san, to }: Move): string[] {
  const name = piece.toUpperCase();
  return [
    simplify(san),
    lan,
    // Saying more than necessary, as in "Nf3d4", "Nfd4", and "N3d4".
    ...(piece === "p"
      ? []
      : [from, from[0], from[1]].map((origin) => `${name}${origin}${to}`)),
  ];
}

/**
 * Reads a typed move as standard notation or coordinates, with or without the
 * move number. Returns null when it is unreadable, illegal, or could mean more
 * than one move.
 */
export function parseMoveText(fen: string, text: string): BoardMove | null {
  const chess = load(fen);
  const wanted = simplify(text.replace(/^\s*\d+\s*\.+/, "")).replace(
    /^[0oO]{2,3}$/,
    (castling) => "O".repeat(castling.length),
  );
  if (!chess || !wanted) return null;
  const moves = chess.moves({ verbose: true });
  const written = (read: (text: string) => string) =>
    moves.filter((move) =>
      spellings(move).some((spelling) => read(spelling) === read(wanted)),
    );
  // Only the capital tells a bishop from the b-pawn, so it counts at first.
  const exact = written((typed) => typed);
  const found =
    exact.length > 0 ? exact : written((typed) => typed.toLowerCase());
  return found.length === 1 ? toBoardMove(found[0]) : null;
}

export function positionStatus(fen: string): PositionStatus | null {
  const chess = load(fen);
  if (!chess) return null;
  const color = chess.turn();
  return {
    turn: color === "w" ? "white" : "black",
    check: chess.inCheck()
      ? (chess.findPiece({ type: "k", color })[0] ?? null)
      : null,
    ended: chess.isCheckmate()
      ? "checkmate"
      : chess.isStalemate()
        ? "stalemate"
        : null,
  };
}
