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
