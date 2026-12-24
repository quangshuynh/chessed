import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { GameLibrary, LibraryListing } from "@/lib/library/game-library";
import type { StorageUnavailableReason } from "@/lib/library/storage";
import {
  DEFAULT_PREFERENCES,
  readPreferences,
  subscribeToPreferences,
  type Preferences,
} from "@/lib/settings/preferences";

import { storageAdvice } from "./storage-advice";

/**
 * Every saved game, kept up to date with changes from any Chessed tab. Null
 * until they have been read once.
 */
export function useLibraryListing(
  library: GameLibrary | null,
): LibraryListing | null {
  const [listing, setListing] = useState<LibraryListing | null>(null);

  useEffect(() => {
    if (!library) return;
    let active = true;
    let reading = false;
    let stale = false;
    async function read(source: GameLibrary) {
      // Saving a review announces several changes; one more read covers them.
      if (reading) {
        stale = true;
        return;
      }
      reading = true;
      do {
        stale = false;
        const next = await source.listGames().catch((): LibraryListing => ({
          entries: [],
          unreadable: [],
          problem: "failed",
        }));
        if (active) setListing(next);
      } while (stale && active);
      reading = false;
    }
    void read(library);
    const unsubscribe = library.subscribe(() => void read(library));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [library]);

  return listing;
}

/**
 * What hides games that may exist, so that no page calls the library empty.
 * Where nothing can be stored there is nothing to hide.
 */
export function outOfReach({
  entries,
  problem,
}: LibraryListing): StorageUnavailableReason | null {
  return entries.length === 0 && problem !== "unsupported" ? problem : null;
}

/** What keeps this device from storing games, or null when nothing does. */
export function describeStorageProblem({
  problem,
}: Pick<LibraryListing, "problem">): string | null {
  if (!problem) return null;
  return problem === "unsupported"
    ? `${storageAdvice(problem)} Games are only here until you reload or close this tab.`
    : `Your saved games cannot be reached. ${storageAdvice(problem)} Games you open before that are only here until then.`;
}

/** Why games opened now will not be here next time, or null when they will. */
export function describeSavingProblem(
  listing: LibraryListing,
  { saveGames }: Preferences,
): string | null {
  const problem = describeStorageProblem(listing);
  if (problem || saveGames) return problem;
  return "Saving is turned off in Settings, so games you open now are only here until you reload or close this tab.";
}

export function usePreferences(): Preferences {
  return useSyncExternalStore(
    subscribeToPreferences,
    readPreferences,
    () => DEFAULT_PREFERENCES,
  );
}

/**
 * The browser's library, or null while rendering on the server. Pages take a
 * library as an optional prop so tests can hand them their own.
 */
export function useBrowserLibrary(
  provided: GameLibrary | undefined,
  open: () => GameLibrary,
): GameLibrary | null {
  const subscribe = useCallback(() => () => undefined, []);
  return useSyncExternalStore(
    subscribe,
    () => provided ?? open(),
    () => provided ?? null,
  );
}
