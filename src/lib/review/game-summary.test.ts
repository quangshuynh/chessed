import { describe, expect, it } from "vitest";

import { cp, mate, scriptedReview } from "@/test-support/review-fixtures";

import {
  describeEvidence,
  describeKeyMoment,
  KEY_MOMENT_LIMIT,
  summarizeGame,
} from "./game-summary";

const LEGAL_MATE =
  '[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0';
/** Level until Black takes the queen and is mated. */
const LEGAL_SCRIPT = [
  ...[30, 30, 30, 40, 40, 40, 60, 60, 90].map(cp),
  [[cp(100), "dxe5 Qxg4"]] as const,
  mate(2),
  mate(1),
  mate(1),
];

/** White has a mate in two and takes a bishop instead. */
const MISSED_MATE =
  '[SetUp "1"]\n[FEN "4r1k1/3Q2pp/1p2p1b1/3p2q1/P3p3/BP4b1/6PP/5R1K w - - 0 28"]\n\n28. hxg3 Qh5+ *';
const MISSED_MATE_SCRIPT = [
  [
    [mate(2), "Qxe8+"],
    [mate(3), "Qxe6+"],
    [cp(300), "Bd6"],
  ] as const,
  cp(-366),
  cp(-366),
];

describe("key moments of a game", () => {
  it("names the move that decided the game", () => {
    const { review } = scriptedReview(LEGAL_MATE, LEGAL_SCRIPT);
    const { moments } = summarizeGame(review, "white");
    expect(moments).toHaveLength(1);
    expect(moments[0]).toMatchObject({
      label: "5... Bxd1",
      before: "level",
      after: "white",
      turningPoint: true,
      decisive: true,
    });
    expect(moments[0].move.ply).toBe(10);
    expect(describeKeyMoment(moments[0])).toBe(
      "This decided the game. Neither side was clearly better before it, and White was from here on.",
    );
  });

  it("does not call a moment decisive when the advantage changed hands again", () => {
    // Black errs on move 2, White gives it straight back on move 3.
    const { review } = scriptedReview(
      '[Result "1-0"]\n\n1. e4 e5 2. Nf3 f6 3. d3 d6 1-0',
      [
        cp(20),
        cp(20),
        cp(20),
        [[cp(20), "Nc6"]],
        [[cp(300), "Nxe5"]],
        cp(10),
        cp(15),
      ],
    );
    const { moments } = summarizeGame(review, "white");
    expect(moments.map(({ label }) => label)).toEqual(["2... f6", "3. d3"]);
    expect(moments.map(({ decisive }) => decisive)).toEqual([false, false]);
    expect(describeKeyMoment(moments[0])).toBe(
      "Neither side was clearly better. After this, White was.",
    );
    expect(describeKeyMoment(moments[1])).toBe(
      "White was clearly better. After this, neither side was.",
    );
  });

  it("never calls a moment decisive in a drawn or unfinished game", () => {
    for (const result of ["1/2-1/2", "*"]) {
      const { review } = scriptedReview(
        `[Result "${result}"]\n\n1. e4 e5 2. Nf3 f6 ${result}`,
        [cp(20), cp(20), cp(20), [[cp(20), "Nc6"]], cp(300)],
      );
      const { moments } = summarizeGame(review, null);
      expect(moments).toHaveLength(1);
      expect(moments[0].decisive).toBe(false);
    }
  });

  it("does not credit a decisive moment to a player who lost anyway", () => {
    const { review } = scriptedReview(
      '[Result "0-1"]\n\n1. e4 e5 2. Nf3 f6 0-1',
      [cp(20), cp(20), cp(20), [[cp(20), "Nc6"]], cp(300)],
    );
    const summary = summarizeGame(review, "black");
    expect(summary.moments[0].decisive).toBe(false);
    expect(summary.finalBalance).toBe("white");
  });

  it("keeps a costly move that did not change who was better", () => {
    const { review } = scriptedReview("1. e4 e5 2. Nf3 f6 3. d3 d6", [
      cp(20),
      cp(20),
      cp(20),
      [[cp(20), "Nc6"]],
      [[cp(900), "Nxe5"]],
      cp(350),
      cp(350),
    ]);
    const { moments } = summarizeGame(review, null);
    expect(moments[1]).toMatchObject({
      label: "3. d3",
      turningPoint: false,
      before: "white",
      after: "white",
    });
    expect(describeKeyMoment(moments[1])).toBe(
      "White was clearly better and stayed so, but gave part of it back.",
    );
  });

  it("tells a worse position made worse from a new problem", () => {
    const { review } = scriptedReview("1. e4 e5 2. Nf3 f6", [
      cp(20),
      cp(20),
      cp(20),
      [[cp(200), "Nc6"]],
      cp(700),
    ]);
    // White went on to win, but the game was decided before this.
    const { moments } = summarizeGame(review, "white");
    expect(moments[0]).toMatchObject({ turningPoint: false, decisive: false });
    expect(describeKeyMoment(moments[0])).toBe(
      "White was already clearly better, and this made it worse for Black.",
    );
  });

  it("never holds the engine's own first choice against a player", () => {
    // Morphy's 15. Bxd7+ wins by force, and the score still drops: the search
    // before it was too hopeful. A bare score means the engine agreed.
    const { review } = scriptedReview(
      "1. e4 e5 2. Nf3 Nc6",
      [20, 20, 676, 294, 294].map(cp),
    );
    expect(review.moves[2]).toMatchObject({ san: "Nf3", playedBestMove: true });
    expect(summarizeGame(review, "white").moments).toEqual([]);
  });

  it("leaves out moves that cost less than a mistake", () => {
    const { review } = scriptedReview("1. e4 e5 2. a3 Nc6", [
      cp(30),
      cp(30),
      [[cp(60), "Nf3 Nc6"]],
      cp(10),
      cp(10),
    ]);
    const summary = summarizeGame(review, null);
    expect(summary.players.white.inaccuracies).toBe(1);
    expect(summary.moments).toEqual([]);
  });

  it("calls a stalemate level, whoever was winning", () => {
    const { review } = scriptedReview(
      '[SetUp "1"]\n[FEN "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1"]\n[Result "1/2-1/2"]\n\n1. Qf7 1/2-1/2',
      [[[mate(1), "Qf8#"]]],
    );
    const { finalBalance, moments } = summarizeGame(review, null);
    expect(finalBalance).toBe("level");
    expect(moments[0]).toMatchObject({ before: "white", after: "level" });
    expect(describeKeyMoment(moments[0])).toBe(
      "White was clearly better. After this, neither side was.",
    );
  });

  it("describes a swing inside a game neither side was clearly winning", () => {
    const { review } = scriptedReview("1. e4 e5 2. Nf3 f6", [
      cp(20),
      cp(20),
      cp(20),
      [[cp(-140), "Nc6"]],
      cp(140),
    ]);
    const moment = summarizeGame(review, null).moments.at(-1)!;
    expect(moment).toMatchObject({ label: "2... f6", turningPoint: false });
    expect(describeKeyMoment(moment)).toBe(
      "Neither side was clearly better before or after, but the balance tipped toward White.",
    );
  });

  it("claims nothing about positions without evidence", () => {
    const { review } = scriptedReview(LEGAL_MATE, LEGAL_SCRIPT);
    const moves = review.moves.map((move) =>
      move.ply === 12 ? { ...move, playerOutcomeAfter: null } : move,
    );
    const { moments } = summarizeGame({ ...review, moves }, "white");
    expect(moments[0]).toMatchObject({ turningPoint: true, decisive: false });
  });

  it("ignores a slow drift that no single move caused", () => {
    const { review } = scriptedReview("1. e4 e5 2. Nf3 Nc6 3. Bb5", [
      cp(100),
      cp(115),
      cp(130),
      cp(145),
      cp(158),
      cp(158),
    ]);
    expect(summarizeGame(review, null).moments).toEqual([]);
  });

  it("limits itself to the costliest moments, in game order", () => {
    // Both sides blunder in turn: every move flips a won game.
    const { review } = scriptedReview(
      "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O",
      [
        [[cp(300), "d4"]],
        [[cp(-300), "d5"]],
        [[cp(300), "d4"]],
        [[cp(-300), "d5"]],
        [[cp(300), "d4"]],
        [[cp(-300), "d5"]],
        [[cp(300), "Bxc6"]],
        [[cp(-900), "b5"]],
        [[cp(300), "Bxc6"]],
        cp(290),
      ],
    );
    const { moments } = summarizeGame(review, null);
    expect(moments).toHaveLength(KEY_MOMENT_LIMIT);
    const plies = moments.map(({ move }) => move.ply);
    expect(plies).toEqual([...plies].sort((left, right) => left - right));
    // 4. Ba4 let a winning position become a lost one: the costliest by far.
    expect(moments.map(({ label }) => label)).toContain("4. Ba4");
  });

  it("numbers moves from a custom Black-to-move start", () => {
    const { review } = scriptedReview(
      '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/3q4/4K2R b K - 0 31"]\n\n31... Qd5 32. O-O Qh5',
      [[[cp(-900), "Kf7"]], cp(20), cp(20), cp(20)],
    );
    const { moments } = summarizeGame(review, null);
    expect(moments[0].label).toBe("31... Qd5");
    expect(moments[0]).toMatchObject({ before: "black", after: "level" });
  });
});

describe("what each player's mistakes had in common", () => {
  it("groups flagged moves by what the evidence shows", () => {
    const { review } = scriptedReview(LEGAL_MATE, LEGAL_SCRIPT);
    const { players } = summarizeGame(review, "white");
    expect(players.white).toMatchObject({
      inaccuracies: 0,
      mistakes: 0,
      blunders: 0,
      misses: 0,
      themes: [],
    });
    expect(players.black.blunders).toBe(1);
    expect(players.black.themes).toEqual([
      { theme: "allowed-mate", plies: [10] },
    ]);
  });

  it("counts a move once, under the label the review shows for it", () => {
    // 28. hxg3 is a Miss, and by its cost it would be a Blunder as well.
    const { review } = scriptedReview(MISSED_MATE, MISSED_MATE_SCRIPT);
    expect(review.moves[0]).toMatchObject({
      classification: { classification: "blunder" },
      specialClassification: { classification: "miss" },
    });
    const { white } = summarizeGame(review, null).players;
    expect(white).toMatchObject({
      inaccuracies: 0,
      mistakes: 0,
      blunders: 0,
      misses: 1,
      themes: [{ theme: "missed-mate", plies: [review.moves[0].ply] }],
    });
  });
});

describe("the evidence behind a review", () => {
  it("states what was searched, how deeply, and by what", () => {
    const { review } = scriptedReview(LEGAL_MATE, LEGAL_SCRIPT);
    expect(describeEvidence(review)).toEqual([
      "Stockfish 18 Lite WASM searched 13 positions to depth 12.",
      "The final position ended the game by rule and needed no engine.",
    ]);
  });

  it("admits positions without evidence", () => {
    const { review } = scriptedReview("1. e4", [cp(20), cp(20)]);
    expect(
      describeEvidence({
        ...review,
        provenance: { ...review.provenance, unavailablePositionCount: 1 },
      }).at(-1),
    ).toBe("1 position has no engine evidence and was left out.");
  });
});
