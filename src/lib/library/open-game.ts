import { parsePgnToReviewGame, PgnParseError } from "@/lib/chess/pgn";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type { ReviewSessionPayload } from "@/lib/review/session-store";

import type { GameHome, GameLibrary, TabOnlyReason } from "./game-library";
import type { SavedGame } from "./saved-game";
import type { StorageUnavailableReason } from "./storage";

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
  /** There is a game, but its moves cannot be read. */
  | { status: "unreadable" }
  /** Saved games cannot be reached, so this one may well still exist. */
  | { status: "unavailable"; problem: StorageUnavailableReason };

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
  if (home === "tab") options.saveSession(game.id, payload);
  return game.id;
}

/** What the session would hold if the game had just been imported here. */
export function toSession(game: SavedGame): ReviewSessionPayload {
  const { black, playerColor, source, url, white } = game;
  return {
    source,
    pgn: game.pgn,
    createdAt: game.importedAt,
    summary: {
      id: game.id,
      requestedUsername: playerColor ? game[playerColor].name : undefined,
      white: white.name,
      black: black.name,
      whiteRating: white.rating ?? undefined,
      blackRating: black.rating ?? undefined,
      url: url ?? undefined,
    },
  };
}

export type FoundGame = Extract<OpenedGame, { status: "found" }>;
type Placement = { game: SavedGame } & (
  { home: "device" } | { home: "tab"; tabReason: TabOnlyReason }
);

function place(parsed: ParsedReviewGame, placed: Placement): FoundGame {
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

/** The game that is open, after its record changed or found another home. */
export function withRecord(
  opened: FoundGame,
  { game, home }: { game: SavedGame; home: GameHome },
): FoundGame {
  if (home === "device") return place(opened.parsed, { game, home });
  const tabReason = opened.home === "tab" ? opened.tabReason : "unavailable";
  return place(opened.parsed, { game, home, tabReason });
}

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
  const settled = await library.settleGame(id);
  if (settled) return withMoves(settled);
  const saved = await library.getGame(id);
  if (saved.status === "found") {
    // Only affects sorting; not worth making anyone wait for.
    void library.markOpened(id).catch(() => undefined);
    return withMoves({ game: saved.game, home: "device" });
  }
  const session = readSession(id);
  if (session) {
    return readMoves(session.pgn)
      ? withMoves(await library.importGame(session))
      : { status: "unreadable" };
  }
  return saved.status === "damaged" ? { status: "unreadable" } : saved;
}

function readMoves(pgn: string): ParsedReviewGame | null {
  try {
    return parsePgnToReviewGame(pgn);
  } catch (error) {
    if (!(error instanceof PgnParseError)) throw error;
    return null;
  }
}

function withMoves(placed: Placement): OpenedGame {
  const parsed = readMoves(placed.game.pgn);
  return parsed ? place(parsed, placed) : { status: "unreadable" };
}
