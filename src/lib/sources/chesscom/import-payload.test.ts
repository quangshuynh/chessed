import { describe, expect, it } from "vitest";

import { previewImport } from "@/lib/library/saved-game";

import { toImportPayload } from "./import-payload";
import type { ChessComRecentGame } from "./types";

const NOW = "2026-10-04T12:00:00.000Z";
const GAME: ChessComRecentGame = {
  id: "uuid-1",
  url: "https://www.chess.com/game/live/42",
  pgn: '[White "Alice"]\n[Black "bob"]\n[Result "0-1"]\n[TimeControl "180+2"]\n\n1. f3 e5 0-1',
  white: { username: "Alice", rating: 1200, result: "resigned" },
  black: { username: "bob", rating: 1250, result: "win" },
  playerColor: "black",
  result: "win",
  timeControl: "180+2",
  timeClass: "blitz",
  date: "2026-10-03T21:15:00.000Z",
};

describe("importing a Chess.com game", () => {
  it("carries over the players, the clock, and whose game it is", () => {
    const payload = toImportPayload(GAME, { username: "Bob", now: NOW });
    expect(payload && previewImport(payload)).toEqual({
      source: "chesscom",
      url: "https://www.chess.com/game/live/42",
      externalId: "chess.com:live:42",
      white: { name: "Alice", rating: 1200 },
      black: { name: "bob", rating: 1250 },
      result: "0-1",
      playerColor: "black",
      timeControl: "180+2",
      timeClass: "blitz",
      playedOn: "2026-10-03",
    });
  });

  it("has nothing to offer when Chess.com sends no moves", () => {
    const withoutMoves = { ...GAME, pgn: undefined };
    expect(
      toImportPayload(withoutMoves, { username: "Bob", now: NOW }),
    ).toBeNull();
  });
});
