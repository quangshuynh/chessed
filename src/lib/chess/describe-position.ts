import { Chess, SQUARES, type PieceSymbol, type Square } from "chess.js";

const PIECES: readonly [PieceSymbol, string][] = [
  ["k", "king"],
  ["q", "queen"],
  ["r", "rook"],
  ["b", "bishop"],
  ["n", "knight"],
  ["p", "pawn"],
];

function load(fen: string): Chess | null {
  try {
    return new Chess(fen);
  } catch {
    return null;
  }
}

function joinSquares(squares: readonly string[]): string {
  if (squares.length < 3) return squares.join(" and ");
  return `${squares.slice(0, -1).join(", ")}, and ${squares.at(-1)}`;
}

/** Everything on the board as one sentence per side, for screen readers. */
export function describePosition(fen: string): string {
  const chess = load(fen);
  if (!chess) return "";
  const side = (color: "w" | "b") =>
    PIECES.flatMap(([type, name]) => {
      const squares = [...chess.findPiece({ type, color })].sort();
      return squares.length > 0
        ? [`${name}${squares.length > 1 ? "s" : ""} ${joinSquares(squares)}`]
        : [];
    }).join(", ");
  const turn = chess.turn() === "w" ? "White" : "Black";
  return `White: ${side("w")}. Black: ${side("b")}. ${turn} to move.`;
}

export function pieceNameAt(fen: string, square: string): string | null {
  const piece = load(fen)?.get(square as Square);
  return PIECES.find(([type]) => type === piece?.type)?.[1] ?? null;
}

/** Every square with what stands on it, such as "e4, white pawn". */
export function describeSquares(fen: string): ReadonlyMap<string, string> {
  const chess = load(fen);
  return new Map(
    SQUARES.map((square) => {
      const piece = chess?.get(square);
      const name = PIECES.find(([type]) => type === piece?.type)?.[1];
      return [
        square,
        piece
          ? `${square}, ${piece.color === "w" ? "white" : "black"} ${name}`
          : `${square}, empty`,
      ];
    }),
  );
}
