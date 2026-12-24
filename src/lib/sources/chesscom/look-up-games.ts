import type { ChessComGamesResponse } from "./types";

/**
 * Asks Chessed's own server for a player's recent public games. Rejects with a
 * message for the reader, or with an `AbortError` once `signal` is aborted.
 */
export async function lookUpGames(
  username: string,
  signal: AbortSignal,
): Promise<ChessComGamesResponse> {
  let answer: Partial<ChessComGamesResponse & { error: string }>;
  try {
    const response = await fetch(
      `/api/chesscom/${encodeURIComponent(username)}/games`,
      { signal },
    );
    answer = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(
      "Chess.com could not be reached. Check your connection and try again.",
    );
  }
  if (!answer.username || !answer.games) {
    throw new Error(
      answer.error ?? "Chess.com sent an answer Chessed cannot read.",
    );
  }
  return { username: answer.username, games: answer.games };
}
