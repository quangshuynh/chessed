import { Chess } from "chess.js";

import type { TerminalReason } from "@/lib/review/interfaces";

export interface TerminalState {
  reason: TerminalReason;
  winner: "white" | "black" | null;
}

/** Same pieces, side to move, castling rights, and en passant square. */
export function repetitionKey(fen: string): string {
  return fen.split(" ").slice(0, 4).join(" ");
}

/**
 * Decides by the rules alone whether a position ends the game. Repetition is
 * only visible with the positions that came before it.
 */
export function terminalStateOf(
  fen: string,
  earlierPositions: readonly string[],
): TerminalState | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    return {
      reason: "checkmate",
      winner: chess.turn() === "w" ? "black" : "white",
    };
  }
  if (chess.isStalemate()) return { reason: "stalemate", winner: null };
  if (chess.isInsufficientMaterial()) {
    return { reason: "insufficient-material", winner: null };
  }
  const key = repetitionKey(fen);
  const occurrences = earlierPositions.filter(
    (position) => repetitionKey(position) === key,
  ).length;
  if (occurrences >= 2) {
    return { reason: "threefold-repetition", winner: null };
  }
  if (chess.isDrawByFiftyMoves()) {
    return { reason: "fifty-move-rule", winner: null };
  }
  return chess.isGameOver() ? { reason: "draw", winner: null } : null;
}
