import { describe, expect, it } from "vitest";

import type { EngineEvaluation } from "@/lib/review/interfaces";
import { cp, mate, scriptedReview } from "@/test-support/review-fixtures";

import {
  nextPracticePlies,
  nextPracticeSet,
  practicePliesByCost,
  selectPracticePositions,
  type PracticePosition,
} from "./practice-positions";
import type { PracticeOutcomes, PracticeStatus } from "./practice-outcome";

const describeAll = (positions: readonly PracticePosition[]) =>
  positions.map(({ move, kind }) => `${move.ply}:${move.san}:${kind}`);

/**
 * White blunders on move 2, Black returns the favor on move 3, and White plays
 * a mild inaccuracy on move 4.
 */
const TWO_MISTAKES = scriptedReview("1. e4 e5 2. Ke2 d5 3. f3 Qd6 4. d3 Nc6", [
  cp(30),
  cp(30),
  [
    [cp(30), "Nf3 Nc6"],
    [cp(20), "Nc3 Nf6"],
    [cp(5), "Bc4 Nf6"],
  ],
  cp(-150),
  [
    [cp(-140), "Nf3 dxe4"],
    [cp(-160), "exd5 Qxd5"],
  ],
  [
    [cp(-160), "dxe4 fxe4"],
    [cp(-100), "Nf6 d3"],
  ],
  [
    [cp(-20), "exd5 Nf6"],
    [cp(-30), "d4 exd4"],
  ],
  cp(-75),
  cp(-75),
]).review;

describe("selecting practice positions", () => {
  it("collects only the chosen player's mistakes, in game order", () => {
    expect(describeAll(selectPracticePositions(TWO_MISTAKES, "white"))).toEqual(
      ["3:Ke2:mistake"],
    );
    expect(describeAll(selectPracticePositions(TWO_MISTAKES, "black"))).toEqual(
      ["6:Qd6:mistake"],
    );
  });

  it("adds inaccuracies only on request", () => {
    expect(
      describeAll(
        selectPracticePositions(TWO_MISTAKES, "white", {
          includeInaccuracies: true,
        }),
      ),
    ).toEqual(["3:Ke2:mistake", "7:d3:inaccuracy"]);
  });

  it("measures cost from the player's side for Black as well", () => {
    const [position] = selectPracticePositions(TWO_MISTAKES, "black");
    // -1.60 to -0.20 for White is +1.60 to +0.20 for Black.
    expect(position.outcomeCost).toBeCloseTo(0.5964 - 0.5122, 3);
  });

  it("offers a missed forced mate as a miss", () => {
    const { review } = scriptedReview(
      "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qf3 d6",
      [
        cp(30),
        cp(30),
        cp(20),
        cp(20),
        cp(0),
        [
          [cp(0), "g6 Qf3"],
          [cp(20), "Qe7 Nf3"],
        ],
        [
          [mate(1), "Qxf7#"],
          [cp(100), "Qf3 d6"],
        ],
        cp(40),
        cp(40),
      ],
    );
    expect(describeAll(selectPracticePositions(review, "white"))).toEqual([
      "7:Qf3:miss",
    ]);
    // Black walked into that mate, which is worth practising too.
    expect(describeAll(selectPracticePositions(review, "black"))).toEqual([
      "6:Nf6:blunder",
    ]);
  });

  it("skips a nominal blunder that cost nothing in practice", () => {
    // A distant mate became +20: still completely won.
    const { review } = scriptedReview(
      `[SetUp "1"]\n[FEN "6k1/8/8/8/8/8/1Q6/K6R w - - 0 1"]\n\n1. Qb3+ Kg7 *`,
      [
        [
          [mate(9), "Rg1+ Kf7"],
          [cp(2500), "Qb3+ Kg7"],
        ],
        cp(2500),
        cp(2500),
      ],
    );
    expect(review.moves[0].classification).toMatchObject({
      classification: "blunder",
    });
    expect(selectPracticePositions(review, "white")).toEqual([]);
  });

  it("keeps a short missed mate even when the game stayed won", () => {
    const { review } = scriptedReview(
      `[SetUp "1"]\n[FEN "6k1/5ppp/8/8/8/8/8/K2QR3 w - - 0 1"]\n\n1. Qd2 h6 *`,
      [
        [
          [mate(1), "Qd8#"],
          [cp(2500), "Qd2 h6"],
        ],
        cp(2500),
        cp(2500),
      ],
    );
    expect(describeAll(selectPracticePositions(review, "white"))).toEqual([
      "1:Qd2:miss",
    ]);
  });

  it("offers only positions where the game was still open", () => {
    const offered = (best: EngineEvaluation, after: EngineEvaluation) =>
      selectPracticePositions(
        scriptedReview("1. e4 e5 2. Ke2 d5 *", [
          cp(30),
          cp(30),
          [
            [best, "Nf3 Nc6"],
            [cp(-2000), "Nc3 Nf6"],
          ],
          after,
          after,
        ]).review,
        "white",
      ).length;
    // Lost with every move.
    expect(offered(cp(-400), cp(-900))).toBe(0);
    expect(offered(cp(-400), mate(-2))).toBe(0);
    expect(offered(cp(-390), cp(-900))).toBe(1);
    // Won all the same, unless a quick mate was there.
    expect(offered(cp(1500), cp(400))).toBe(0);
    expect(offered(mate(4), cp(400))).toBe(0);
    expect(offered(cp(1500), cp(390))).toBe(1);
    expect(offered(mate(3), cp(400))).toBe(1);
  });

  it("never asks for a move the player was forced to make", () => {
    // Kb1 is the only legal move; the engine only saw the mate afterwards.
    const { review } = scriptedReview(
      `[SetUp "1"]\n[FEN "7k/8/8/8/8/6q1/7r/K7 w - - 0 1"]\n\n1. Kb1 Qg1# *`,
      [[[cp(-150), "Kb1 Qg1#"]], mate(-1)],
    );
    expect(review.moves[0].classification).toMatchObject({
      classification: "blunder",
    });
    expect(selectPracticePositions(review, "white")).toEqual([]);
  });

  it("offers a repeated position once, at its highest cost", () => {
    const { review } = scriptedReview(
      "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. h4 d5",
      [
        cp(30),
        cp(30),
        [
          [cp(30), "d4 d5"],
          [cp(20), "g3 d5"],
        ],
        cp(-40),
        cp(30),
        cp(30),
        [
          [cp(30), "d4 d5"],
          [cp(20), "g3 d5"],
        ],
        cp(-120),
        cp(-120),
      ],
    );
    expect(
      describeAll(
        selectPracticePositions(review, "white", { includeInaccuracies: true }),
      ),
    ).toEqual(["7:h4:mistake"]);
  });

  it("has nothing to offer for a game without evidence or moves", () => {
    const { review } = scriptedReview("*", [cp(20)]);
    expect(selectPracticePositions(review, "white")).toEqual([]);
  });

  it("works from a custom position with Black to move", () => {
    const { review } = scriptedReview(
      `[SetUp "1"]\n[FEN "4k3/3p4/8/4P3/8/8/8/4K2R b K - 0 23"]\n\n23... d5 24. exd6 *`,
      [
        [
          [cp(150), "Ke7 Rh7"],
          [cp(170), "Kf7 Rh7+"],
        ],
        cp(500),
        cp(500),
      ],
    );
    const [position] = selectPracticePositions(review, "black");
    expect(position.move).toMatchObject({ san: "d5", moveNumber: 23 });
    expect(position.move.fenBefore.split(" ")[1]).toBe("b");
  });
});

describe("choosing a practice set", () => {
  const fake = (ply: number, outcomeCost: number) =>
    ({ move: { ply }, outcomeCost }) as PracticePosition;
  const all = [fake(3, 0.1), fake(9, 0.4), fake(15, 0.2), fake(21, 0.3)];
  const plies = (set: readonly PracticePosition[]) =>
    set.map(({ move }) => move.ply);

  it("takes the costliest mistakes but presents them in game order", () => {
    // Twelve mistakes, each costlier than the one before.
    const many = Array.from({ length: 12 }, (_, index) =>
      fake(2 * index + 1, 0.05 + index / 100),
    );
    expect(plies(nextPracticeSet(many, {}))).toEqual(
      many.slice(2).map(({ move }) => move.ply),
    );
    expect(plies(nextPracticeSet(all, {}))).toEqual([3, 9, 15, 21]);
  });

  it("comes out the same from the moves a saved review lists", () => {
    const many = Array.from({ length: 14 }, (_, index) =>
      fake(2 * index + 1, ((index * 5) % 14) / 100 + 0.05),
    );
    const saved = practicePliesByCost(many);
    expect(saved.slice(0, 3)).toEqual([23, 17, 11]);
    for (const outcomes of [
      {},
      { 23: { status: "solved", attempts: 1 } },
      Object.fromEntries(
        saved.map((ply) => [ply, { status: "assisted", attempts: 2 }]),
      ),
    ] as PracticeOutcomes[]) {
      expect(nextPracticePlies(saved, outcomes)).toEqual(
        plies(nextPracticeSet(many, outcomes)),
      );
    }
    expect(nextPracticePlies([], {})).toEqual([]);
  });

  it("offers what is still open first and everything again after that", () => {
    const record = (statuses: Record<number, PracticeStatus>) =>
      Object.fromEntries(
        Object.entries(statuses).map(([ply, status]) => [
          ply,
          { status, attempts: 1 },
        ]),
      );
    expect(plies(nextPracticeSet(all, {}))).toEqual([3, 9, 15, 21]);
    expect(
      plies(
        nextPracticeSet(
          all,
          record({ 3: "solved", 9: "skipped", 15: "assisted", 21: "revealed" }),
        ),
      ),
    ).toEqual([9, 21]);
    const done = { 3: "solved", 9: "solved", 15: "assisted" } as const;
    expect(
      plies(nextPracticeSet(all, record({ ...done, 21: "solved" }))),
    ).toEqual([3, 9, 15, 21]);
    // A withdrawn mistake is neither open nor worth repeating.
    expect(
      plies(nextPracticeSet(all, record({ ...done, 21: "disputed" }))),
    ).toEqual([3, 9, 15]);
    expect(nextPracticeSet(all.slice(0, 1), record({ 3: "disputed" }))).toEqual(
      [],
    );
  });
});
