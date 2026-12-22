import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { GameLibrary, LibraryListing } from "@/lib/library/game-library";
import {
  DEFAULT_PREFERENCES,
  readPreferences,
  subscribeToPreferences,
  type Preferences,
} from "@/lib/settings/preferences";

export type ListingState =
  | { status: "loading" }
  | { status: "ready"; listing: LibraryListing }
  | { status: "failed" };

/** Every saved game, kept up to date with changes from any Chessed tab. */
export function useLibraryListing(library: GameLibrary | null): ListingState {
  const [state, setState] = useState<ListingState>({ status: "loading" });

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
        const next = await source.listGames().then(
          (listing): ListingState => ({ status: "ready", listing }),
          (): ListingState => ({ status: "failed" }),
        );
        if (active) setState(next);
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

  return state;
}

/** Games may exist that this page cannot see, so it must not say otherwise. */
export function isOutOfReach({ entries, problem }: LibraryListing): boolean {
  return entries.length === 0 && problem !== null && problem !== "unsupported";
}

/** What keeps this device from storing games, or null when nothing does. */
export function describeStorageProblem({
  problem,
}: Pick<LibraryListing, "problem">): string | null {
  if (!problem) return null;
  return problem === "unsupported"
    ? "This browser does not let Chessed store anything, so games are only here until you reload or close this tab."
    : "Your saved games cannot be reached right now. Close other Chessed tabs and reload this page. Games you open before that are only here until then.";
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
