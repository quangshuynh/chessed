import { describe, expect, it } from "vitest";

import {
  finalPosition,
  IllegalMoveError,
  MAX_GAME_LENGTH,
  parsePgnToReviewGame,
  PgnParseError,
  readPgnTags,
} from "@/lib/chess/pgn";

describe("parsePgnToReviewGame", () => {
  it("parses a normal game and reconstructs each position", () => {
    const pgn = `[Event "Rated Blitz game"]
[Site "Chess.com"]
[Date "2024.08.01"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0`;

    const parsed = parsePgnToReviewGame(pgn);

    expect(parsed.headers.White).toBe("Alice");
    expect(parsed.headers.Black).toBe("Bob");
    expect(parsed.moves).toHaveLength(6);
    expect(parsed.positions).toHaveLength(parsed.moves.length + 1);
    expect(parsed.moves[0].san).toBe("e4");
    expect(parsed.moves[5].san).toBe("a6");
  });

  it("uses custom start position from FEN when provided", () => {
    const pgn = `[Event "From Position"]
[SetUp "1"]
[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]
[Result "1/2-1/2"]

1. e4 Ke7 1/2-1/2`;

    const parsed = parsePgnToReviewGame(pgn);

    expect(parsed.startingFen).toBe("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1");
    expect(parsed.positions[0]).toBe(parsed.startingFen);
    expect(parsed.moves[0].san).toBe("e4");
    expect(parsed.moves[1].san).toBe("Ke7");
  });

  it("names the move that cannot be played", () => {
    expect(() => parsePgnToReviewGame("1. e4 e5 2. Ke3 Nc6")).toThrow(
      new IllegalMoveError("Ke3"),
    );
    expect(new IllegalMoveError("Ke3").message).toMatch(
      /Ke3.*not a legal move/,
    );
  });

  it("refuses text that is far too long for one game", () => {
    const text = `1. e4 {${"a".repeat(MAX_GAME_LENGTH)}} e5`;
    expect(() => parsePgnToReviewGame(text)).toThrow(/too long/);
  });

  it("throws a parse error for malformed input", () => {
    expect(() => parsePgnToReviewGame("not valid pgn")).toThrow(PgnParseError);
  });
});

describe("finalPosition", () => {
  it("is where the game ended, with the move that led there", () => {
    const pgn = "1. e4 e5 2. Nf3 Nc6";
    expect(finalPosition(pgn)).toEqual({
      fen: parsePgnToReviewGame(pgn).positions.at(-1),
      lastMove: { from: "b8", to: "c6" },
    });
  });

  it("is the starting position of a game without moves", () => {
    const fen = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
    expect(finalPosition(`[SetUp "1"]\n[FEN "${fen}"]\n\n*`)).toEqual({
      fen,
      lastMove: null,
    });
  });

  it("is unknown when the game cannot be replayed", () => {
    expect(finalPosition("1. e4 e5 2. Ke3")).toBeNull();
    expect(finalPosition("")).toBeNull();
    expect(finalPosition('[Variant "Atomic"]\n\n1. e4')).toBeNull();
  });
});

describe("readPgnTags", () => {
  it.each([
    '[White "Alice"]\n[Black "Bob [GM]"]\n[Result "1-0"]\n\n1. e4 1-0',
    '[ White  "Alice" ] [Black ""]\n1. e4 *',
    // Whoever writes a tag twice means the second one.
    '[White "Alice"]\n[White "Anna"]\n\n1. e4 *',
    '[White "Alice"]\n\n1. e4 {[White "Mallory"]} *',
    "1. e4 e5 *",
  ])("finds the same tags as a full parse of %j", (pgn) => {
    const { headers } = parsePgnToReviewGame(pgn);
    const tags = readPgnTags(pgn);
    expect(headers).toMatchObject(tags);
    for (const name of ["White", "Black"]) {
      expect(tags[name] ?? "?").toBe(headers[name]);
    }
  });

  it("reads quotes and backslashes the way PGN writes them", () => {
    expect(readPgnTags('[Event "The \\"Big\\" \\\\ One"]\n\n*')).toEqual({
      Event: 'The "Big" \\ One',
    });
  });
});
