import { forgetFoundGames } from "@/components/home/use-found-games";
import { forgetLibraryQuery } from "@/components/library/use-library-query";
import type { GameLibrary } from "@/lib/library/game-library";
import { clearReviewSessions } from "@/lib/review/session-store";

/**
 * Removes every trace of the reader's games: what the device stores, and what
 * this tab would otherwise bring back or still show.
 */
export async function clearHistory(library: GameLibrary): Promise<void> {
  await library.clearAll();
  clearReviewSessions();
  forgetLibraryQuery();
  forgetFoundGames();
}
