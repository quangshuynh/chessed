import { describe, expect, it } from "vitest";

import { decodePgnFile, splitPgn } from "./pgn-collection";

const FIRST = `[Event "One"]
[White "Alice"]

1. e4 e5 2. Nf3 1-0`;
const SECOND = `[Event "Two"]
[White "Bob"]

1. d4 {[%clk 0:03:00]} d5 0-1`;

describe("splitting a PGN collection", () => {
  it("separates games and leaves the text of each alone", () => {
    expect(splitPgn(`${FIRST}\n\n${SECOND}\n`)).toEqual([FIRST, SECOND]);
    expect(splitPgn(`${FIRST}\r\n\r\n${SECOND}`)).toHaveLength(2);
    // Some exports leave no empty line between games.
    expect(splitPgn(`${FIRST}\n${SECOND}`)).toEqual([FIRST, SECOND]);
  });

  it("keeps a single game whole, with or without tags", () => {
    expect(splitPgn(FIRST)).toEqual([FIRST]);
    expect(splitPgn("1. e4 e5\n2. Nf3")).toEqual(["1. e4 e5\n2. Nf3"]);
    expect(splitPgn(`\uFEFF${FIRST}`)).toEqual([FIRST]);
  });

  it("separates games without tags where one has ended", () => {
    const games = [
      "1. e4 e5 2. Nf3 1-0",
      "1. d4 d5 2. c4\n2... e6 {solid} 0-1 {Black won on time.}",
      "1. c4 ; quiet\n1/2-1/2",
      "1.g3 *",
    ];
    expect(splitPgn(games.join("\n\n"))).toEqual(games);
    expect(splitPgn(games.join("\n"))).toEqual(games);
  });

  it("does not take a result in the notes for the end of a game", () => {
    for (const notes of [
      "1. e4 {better than\n1. d4 was 1-0\n1. c4 in the last round} e5 1-0",
      "1. e4 e5 ; in the cup this went 1-0\n2. Nf3 *",
      "1. e4 e5 (1... c5 was 0-1)\n2. Nf3 *",
      "1. e4 e5 2. Nf3 1-0\n{Black resigned: 1. e4 is hard to meet.}",
    ]) {
      expect(splitPgn(notes)).toEqual([notes]);
    }
  });

  it("finds nothing in blank text", () => {
    expect(splitPgn("")).toEqual([]);
    expect(splitPgn(" \n\r\n\t")).toEqual([]);
  });

  it("does not mistake comments for the start of a game", () => {
    const annotated = `[Event "Notes"]

1. e4 {a comment with
[White "not a tag"]
inside} e5
; [Event "nor is this"]
2. Nf3 *`;
    expect(splitPgn(annotated)).toEqual([annotated]);
  });

  it("is not thrown off by braces inside a tag", () => {
    const odd = `[Event "Club {A"]\n\n1. e4 *`;
    expect(splitPgn(`${odd}\n\n${SECOND}`)).toEqual([odd, SECOND]);
  });

  it("keeps games without any moves", () => {
    const bye = `[Event "Bye"]\n\n1-0`;
    expect(splitPgn(`${bye}\n\n${FIRST}`)).toEqual([bye, FIRST]);
  });

  it("stays quick on a large file", () => {
    const games = Array.from({ length: 2_000 }, (_, index) =>
      SECOND.replace("Two", `Round ${index}`),
    );
    const started = performance.now();
    expect(splitPgn(games.join("\n\n"))).toHaveLength(2_000);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("reading a PGN file", () => {
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;

  it("understands both encodings such files come in", () => {
    expect(decodePgnFile(new TextEncoder().encode("Réti").buffer)).toBe("Réti");
    expect(decodePgnFile(bytes(0x52, 0xe9, 0x74, 0x69))).toBe("Réti");
  });
});
