import type { ReviewSessionPayload } from "@/lib/review/session-store";

import type { ChessComRecentGame } from "./types";

/** Null when Chess.com did not send the moves, which happens now and then. */
export function toImportPayload(
  game: ChessComRecentGame,
  options: {
    /** The player whose games were asked for. */
    username: string;
    now: string;
  },
): ReviewSessionPayload | null {
  if (!game.pgn) return null;
  return {
    source: "chesscom",
    pgn: game.pgn,
    createdAt: options.now,
    summary: {
      id: game.id,
      requestedUsername: options.username,
      white: game.white.username,
      black: game.black.username,
      whiteRating: game.white.rating,
      blackRating: game.black.rating,
      result: game.result,
      playerColor: game.playerColor,
      timeControl: game.timeControl,
      timeClass: game.timeClass,
      date: game.date,
      url: game.url,
    },
  };
}
