import { useCallback, useState } from "react";

import { previewImport, type ImportPreview } from "@/lib/library/saved-game";
import type { ReviewSessionPayload } from "@/lib/review/session-store";

export interface FoundGame {
  payload: ReviewSessionPayload;
  preview: ImportPreview;
}

/** Games to choose from, none of which has been opened or saved yet. */
export interface FoundGames {
  title: string;
  /** Whose games these are, or null when they came from a PGN. */
  username: string | null;
  games: readonly FoundGame[];
  /** Games that cannot be listed because they came without their moves. */
  withoutMoves: number;
}

export function toFoundGames(
  payloads: readonly ReviewSessionPayload[],
): FoundGame[] {
  return payloads.map((payload) => ({
    payload,
    preview: previewImport(payload),
  }));
}

/**
 * Reviewing one game after another means coming back to this list each time,
 * so it outlives the page. It does not outlive the tab: it may be megabytes.
 */
let remembered: FoundGames | null = null;

export function forgetFoundGames(): void {
  remembered = null;
}

export function useFoundGames() {
  const [found, setFound] = useState(() => remembered);
  const update = useCallback((next: FoundGames | null) => {
    remembered = next;
    setFound(next);
  }, []);
  return [found, update] as const;
}
