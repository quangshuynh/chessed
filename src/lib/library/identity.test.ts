import { describe, expect, it } from "vitest";

import { parsePgnToReviewGame } from "@/lib/chess/pgn";

import { externalGameId, identifyGame, safeExternalUrl } from "./identity";

const TAGS = `[Event "Club championship"]
[Site "Local club"]
[Date "2026.10.04"]
[Round "3"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]`;
const MOVES = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0";

const identify = (pgn: string, externalUrl?: string) =>
  identifyGame({ game: parsePgnToReviewGame(pgn), externalUrl });

describe("game identity", () => {
  it("is stable across releases for the same game", () => {
    // Saved games and their URLs depend on these exact values. If this fails,
    // existing libraries would silently duplicate every game on re-import.
    expect(identify(`${TAGS}\n\n${MOVES}`)).toEqual({
      id: "66ecdac0f303d5b74341892b90f424b5",
      contentKey: "78d8dd5c51b2d4945c54bc8c9b127858",
      externalId: null,
    });
  });

  it("ignores comments, annotations, variations, clocks, and layout", () => {
    const annotated = `[White "Alice"]
[Black "Bob"]
[Site "Local  club"]
[Round "3"]
[Date "2026.10.04"]
[Event "Club championship"]
[Annotator "Someone"]

1. e4 {[%clk 0:10:00] best by test} e5 (1... c5 2. Nf3 d6)
2. Nf3 $1 Nc6
3. Bb5 a6 *`;
    expect(identify(annotated).id).toBe(identify(`${TAGS}\n\n${MOVES}`).id);
  });

  it("does not depend on whether a result was recorded", () => {
    const withoutResult = `${TAGS.replace('"1-0"', '"*"')}\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *`;
    expect(identify(withoutResult).id).toBe(identify(`${TAGS}\n\n${MOVES}`).id);
  });

  it.each([
    ["White", "Alice", "Carol"],
    ["Black", "Bob", "Dan"],
    ["Date", "2026.10.04", "2026.10.05"],
    ["Round", "3", "4"],
    ["Event", "Club championship", "Rapid open"],
  ])(
    "keeps games apart that share every move but differ in %s",
    (_tag, from, to) => {
      const first = identify(`${TAGS}\n\n${MOVES}`);
      const second = identify(`${TAGS.replace(from, to)}\n\n${MOVES}`);
      expect(second.id).not.toBe(first.id);
      // The chess content is identical, so engine evidence may be shared.
      expect(second.contentKey).toBe(first.contentKey);
    },
  );

  it("separates a game from its own prefix and from a transposition", () => {
    const base = identify(`${TAGS}\n\n1. Nf3 d5 2. g3 Nf6 *`);
    const longer = identify(`${TAGS}\n\n1. Nf3 d5 2. g3 Nf6 3. Bg2 *`);
    const transposed = identify(`${TAGS}\n\n1. g3 d5 2. Nf3 Nf6 *`);
    expect(new Set([base.id, longer.id, transposed.id]).size).toBe(3);
    expect(
      new Set([base.contentKey, longer.contentKey, transposed.contentKey]).size,
    ).toBe(3);
  });

  it("separates custom starting positions, sides to move, and promotions", () => {
    const from = (fen: string, moves: string) =>
      identify(`[SetUp "1"]\n[FEN "${fen}"]\n\n${moves} *`).contentKey;
    const queen = from("8/P6k/8/8/8/8/7K/8 w - - 0 40", "40. a8=Q");
    const knight = from("8/P6k/8/8/8/8/7K/8 w - - 0 40", "40. a8=N");
    const later = from("8/P6k/8/8/8/8/7K/8 w - - 0 41", "41. a8=Q");
    expect(new Set([queen, knight, later]).size).toBe(3);
  });

  it("treats equivalent spellings of one starting position as one", () => {
    // chess.js drops an en passant square no pawn can use.
    const spelled = identify(
      `[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"]\n\n1... e5 *`,
    );
    const canonical = identify(
      `[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]\n\n1... e5 *`,
    );
    expect(spelled.contentKey).toBe(canonical.contentKey);
  });
});

describe("external game links", () => {
  it.each([
    ["https://www.chess.com/game/live/123456", "chess.com:live:123456"],
    ["http://chess.com/game/live/123456/", "chess.com:live:123456"],
    ["https://www.chess.com/live/game/123456?tab=x", "chess.com:live:123456"],
    ["https://www.chess.com/game/daily/77#5", "chess.com:daily:77"],
    ["https://lichess.org/AbCdEfGh", "lichess.org:AbCdEfGh"],
    ["https://lichess.org/AbCdEfGh/black#20", "lichess.org:AbCdEfGh"],
    // A 12-character Lichess link is one player's private view of the game.
    ["https://lichess.org/AbCdEfGhIjKl", "lichess.org:AbCdEfGh"],
  ])("normalizes %s", (url, expected) => {
    expect(externalGameId(url)).toBe(expected);
  });

  it.each([
    "https://example.com/game/live/123456",
    "https://chess.com.evil.example/game/live/123456",
    "https://www.chess.com/member/someone",
    "https://lichess.org/training",
    "https://lichess.org/analysis",
    "Local club",
    "",
    undefined,
  ])("does not invent an id for %s", (url) => {
    expect(externalGameId(url)).toBeNull();
  });

  it("matches an API import with a pasted PGN of the same Chess.com game", () => {
    const fromApi = identify(
      `[White "Alice"]\n[Black "Bob"]\n\n${MOVES}`,
      "https://www.chess.com/game/live/42",
    );
    const pasted = identify(
      `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "alice"]\n[Black "Bob"]\n[Link "https://www.chess.com/game/live/42"]\n\n${MOVES}`,
    );
    expect(pasted.id).toBe(fromApi.id);
    expect(pasted.externalId).toBe("chess.com:live:42");
  });

  it("reads a Lichess game id from its Site tag", () => {
    expect(
      identify(`[Site "https://lichess.org/AbCdEfGh"]\n\n${MOVES}`).externalId,
    ).toBe("lichess.org:AbCdEfGh");
  });

  it("does not merge different moves published under one link", () => {
    const url = "https://www.chess.com/game/live/42";
    expect(identify("1. e4 e5 *", url).id).not.toBe(
      identify("1. e4 c5 *", url).id,
    );
  });

  it("keeps only http and https links for display", () => {
    expect(safeExternalUrl("https://www.chess.com/game/live/42")).toBe(
      "https://www.chess.com/game/live/42",
    );
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "not a url",
      undefined,
    ]) {
      expect(safeExternalUrl(url)).toBeNull();
    }
  });
});
