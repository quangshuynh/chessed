import { PgnParseError } from "@/lib/chess/pgn";

/** The game was kept, but its page cannot be loaded. */
export class OfflineError extends Error {}

/** What stood in the way of opening a game, for the reader. */
export function describeOpeningProblem(error: unknown): string {
  if (error instanceof PgnParseError) return error.message;
  return error instanceof OfflineError
    ? "You are offline, so the review cannot load. The game is in your library now, and can be opened from there later."
    : "This game could not be opened. Try again.";
}
