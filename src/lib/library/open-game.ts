import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type { ReviewSessionPayload } from "@/lib/review/session-store";

import type { GameLibrary, TabOnlyReason } from "./game-library";
import type { SavedGame } from "./saved-game";

export type OpenedGame =
  | {
      status: "found";
      game: SavedGame;
      parsed: ParsedReviewGame;
      home: "device";
    }
  | {
      status: "found";
      game: SavedGame;
      parsed: ParsedReviewGame;
      home: "tab";
      /** Why the game is not kept on the device. */
      tabReason: TabOnlyReason;
    }
  | { status: "missing" }
  /** There is a record, but no game can be read from it. */
  | { status: "unreadable" }
  /** Saved games cannot be reached, so this one may well still exist. */
  | { status: "unavailable" };

/**
 * Adds a game to the library and returns the id of its review page. A game
 * that stays in this tab is also noted in the tab's session, because the
 * library's memory does not outlive a reload and the session does.
 */
export async function importForReview(
  payload: ReviewSessionPayload,
  options: {
    library: GameLibrary;
    saveSession: (id: string, payload: ReviewSessionPayload) => void;
  },
): Promise<string> {
  const { game, home } = await options.library.importGame(payload);
  if (home === "tab") {
    try {
      options.saveSession(game.id, payload);
    } catch {
      // The game still opens; it just will not survive a reload.
    }
  }
  return game.id;
}

type FoundGame = Extract<OpenedGame, { status: "found" }>;

/**
 * Finds the game behind a link. The library comes first; a game that only this
 * tab's session remembers is adopted into it, so older links keep working and
 * reloading a tab-only game does too.
 */
export async function openGame(
  id: string,
  options: {
    library: GameLibrary;
    readSession: (id: string) => ReviewSessionPayload | undefined;
  },
): Promise<OpenedGame> {
  const { library, readSession } = options;
  const saved = await library.getGame(id);
  if (saved.status === "found") {
    const { game } = saved;
    const parsed = parsePgnToReviewGame(game.pgn);
    if (saved.home === "device") {
      // Only affects sorting; not worth making anyone wait for.
      void library.markOpened(id).catch(() => undefined);
      return { status: "found", game, parsed, home: "device" };
    }
    const settled = await library.settleGame(id);
    if (settled) return withParsed(settled, parsed);
  }
  const session = readSession(id);
  if (session) {
    try {
      const parsed = parsePgnToReviewGame(session.pgn);
      return withParsed(await library.importGame(session), parsed);
    } catch {
      return { status: "unreadable" };
    }
  }
  if (saved.status === "damaged") return { status: "unreadable" };
  return {
    status: (await library.deviceProblem()) ? "unavailable" : "missing",
  };
}

function withParsed(
  placed: Awaited<ReturnType<GameLibrary["importGame"]>>,
  parsed: ParsedReviewGame,
): FoundGame {
  const { game } = placed;
  return placed.home === "device"
    ? { status: "found", game, parsed, home: "device" }
    : {
        status: "found",
        game,
        parsed,
        home: "tab",
        tabReason: placed.tabReason,
      };
}
