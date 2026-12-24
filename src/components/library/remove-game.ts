import type { GameLibrary } from "@/lib/library/game-library";
import { toSession } from "@/lib/library/open-game";
import type { SavedGame } from "@/lib/library/saved-game";
import {
  forgetReviewSession,
  readReviewSession,
  saveReviewSession,
} from "@/lib/review/session-store";

/**
 * Removes a game from the library and from this tab's session, which would
 * otherwise bring it back at the next visit to its page. Returns the way to
 * undo that, or null if there was nothing left to remove.
 */
export async function removeGame(
  library: GameLibrary,
  game: SavedGame,
): Promise<(() => Promise<void>) | null> {
  const records = await library.removeGame(game.id);
  const session = readReviewSession(game.id);
  forgetReviewSession(game.id);
  if (!records) return null;
  return async () => {
    const home = await library.restoreGame(records);
    // The session is what lets a game that only this tab has survive a reload.
    const copy = session ?? (home === "tab" ? toSession(game) : null);
    if (copy) saveReviewSession(game.id, copy);
  };
}

/** There is nothing in a record without moves that would be worth undoing. */
export async function removeUnreadable(
  library: GameLibrary,
  ids: readonly string[],
): Promise<void> {
  await Promise.all(ids.map((id) => library.removeGame(id)));
  ids.forEach(forgetReviewSession);
}
