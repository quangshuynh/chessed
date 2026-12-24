import { Chess, type Color } from "chess.js";

export const MATERIAL_VALUES = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
} as const;

export type MaterialPiece = keyof typeof MATERIAL_VALUES;

export interface MaterialProjection {
  initialBalance: number;
  minimumBalance: number;
  finalBalance: number;
  exposure: number;
  sustainedLoss: number;
  firstMove: {
    capture: boolean;
    capturedPiece: MaterialPiece | null;
    capturedValue: number;
    materialGain: number;
    capturedPieceDefended: boolean;
    check: boolean;
    promotion: boolean;
  };
}

function material(chess: Chess, color: Color): number {
  return chess
    .board()
    .flat()
    .filter(
      (piece): piece is NonNullable<typeof piece> =>
        piece !== null && piece.color === color && piece.type !== "k",
    )
    .reduce(
      (total, piece) => total + MATERIAL_VALUES[piece.type as MaterialPiece],
      0,
    );
}

export function materialBalance(fen: string, color: Color): number {
  const chess = new Chess(fen);
  const opponent = color === "w" ? "b" : "w";
  return material(chess, color) - material(chess, opponent);
}

/** Replay legal UCI moves and measure material only; this is not an evaluation. */
export function projectMaterial(
  fen: string,
  principalVariationUci: readonly string[],
  color: Color,
): MaterialProjection | null {
  const chess = new Chess(fen);
  const initialBalance = materialBalance(chess.fen(), color);
  let minimumBalance = initialBalance;
  let finalBalance = initialBalance;
  let firstMove: MaterialProjection["firstMove"] | null = null;

  for (const uci of principalVariationUci) {
    const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
    if (!match) return null;
    let move;
    try {
      move = chess.move({ from: match[1], to: match[2], promotion: match[3] });
    } catch {
      return null;
    }
    if (!move) return null;
    // Counting rebuilds the position, and only a capture or a promotion changes
    // material. The first move always counts: chess.js can turn an impossible en
    // passant square in a custom FEN into a pawn while it moves.
    if (!firstMove || move.captured || move.promotion) {
      finalBalance = materialBalance(chess.fen(), color);
      minimumBalance = Math.min(minimumBalance, finalBalance);
    }
    if (!firstMove) {
      const capturedPiece =
        (move.captured as MaterialPiece | undefined) ?? null;
      const opponent = color === "w" ? "b" : "w";
      firstMove = {
        capture: capturedPiece !== null,
        capturedPiece,
        capturedValue: capturedPiece ? MATERIAL_VALUES[capturedPiece] : 0,
        materialGain: finalBalance - initialBalance,
        capturedPieceDefended: capturedPiece
          ? chess.isAttacked(move.to, opponent)
          : false,
        check: chess.inCheck(),
        promotion: Boolean(move.promotion),
      };
    }
  }

  if (!firstMove) return null;
  return {
    initialBalance,
    minimumBalance,
    finalBalance,
    exposure: initialBalance - minimumBalance,
    sustainedLoss: initialBalance - finalBalance,
    firstMove,
  };
}
