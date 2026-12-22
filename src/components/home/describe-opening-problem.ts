import { PgnParseError } from "@/lib/chess/pgn";

/** What stood in the way of opening a game, for the reader. */
export function describeOpeningProblem(error: unknown): string {
  return error instanceof PgnParseError
    ? error.message
    : "This game could not be opened. Try again.";
}
