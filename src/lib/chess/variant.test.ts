import { describe, expect, it } from "vitest";

import {
  parsePgnToReviewGame,
  PgnParseError,
  UnsupportedVariantError,
} from "./pgn";

const withVariant = (variant: string) =>
  `[Variant "${variant}"]\n[White "A"]\n[Black "B"]\n\n1. e4 e5 *`;

describe("variant support", () => {
  it.each([
    "Standard",
    "standard",
    "Chess",
    "Normal",
    "From Position",
    "",
    "?",
  ])("treats a %j tag as standard chess", (variant) => {
    expect(parsePgnToReviewGame(withVariant(variant)).moves).toHaveLength(2);
  });

  // These openings are legal standard chess, so nothing else would stop them
  // being analyzed under the wrong rules.
  it.each(["Atomic", "King of the Hill", "Three-check", "Antichess"])(
    "refuses to analyze %s as if it were standard chess",
    (variant) => {
      expect(() => parsePgnToReviewGame(withVariant(variant))).toThrow(
        UnsupportedVariantError,
      );
    },
  );

  it("names a variant that chess.js itself cannot load", () => {
    const pgn = `[Variant "Chess960"]
[SetUp "1"]
[FEN "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9"]

9. e4 *`;
    expect(() => parsePgnToReviewGame(pgn)).toThrow(/Chess960/);
  });

  it("stays catchable as an ordinary PGN error", () => {
    expect(() => parsePgnToReviewGame(withVariant("Horde"))).toThrow(
      PgnParseError,
    );
  });

  it("ignores variant text inside a comment", () => {
    expect(
      parsePgnToReviewGame(
        `[White "A"]\n\n1. e4 {[Variant "Atomic"] is mentioned here} e5 *`,
      ).moves,
    ).toHaveLength(2);
  });
});
