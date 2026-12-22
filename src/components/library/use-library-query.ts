import { useCallback, useState } from "react";

import {
  DEFAULT_LIBRARY_QUERY,
  parseLibraryQuery,
  type LibraryQuery,
} from "@/lib/library/library-query";

const STORAGE_KEY = "chessed.library.query.v1";

function readQuery(): LibraryQuery {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    return parseLibraryQuery(stored && JSON.parse(stored));
  } catch {
    return DEFAULT_LIBRARY_QUERY;
  }
}

/** The filters may name a player, so they go when the games go. */
export function forgetLibraryQuery(): void {
  window.sessionStorage.removeItem(STORAGE_KEY);
}

/**
 * The filters in use, remembered for this tab so that coming back from a
 * review finds the same list. They stay out of the address on purpose: a
 * server sees addresses, and whom somebody looks for is nobody's business.
 */
export function useLibraryQuery() {
  const [query, setQuery] = useState(readQuery);
  const update = useCallback(
    (change: Partial<LibraryQuery>) =>
      setQuery((known) => {
        const next = { ...known, ...change };
        try {
          window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // The filters still apply until the page is left.
        }
        return next;
      }),
    [],
  );
  return [query, update] as const;
}
