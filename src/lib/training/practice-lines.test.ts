import { describe, expect, it } from "vitest";

import { cp, scriptedReview } from "@/test-support/review-fixtures";

import { judgeFromCheck, judgeFromReview } from "./judge-attempt";
import { practiceLines } from "./practice-lines";
import { selectPracticePositions } from "./practice-positions";

const { game, review } = scriptedReview("1. e4 e5 2. Qh5 g6 3. Qf3 d6", [
  cp(30),
  cp(30),
  cp(20),
  [
    [cp(20), "Nc6 Bc4 g6"],
    [cp(25), "Qe7 Nc3"],
    [cp(60), "d6 Bc4"],
  ],
  [[cp(700), "Qxe5+ Qe7 Qxh8"]],
  cp(-10),
  cp(-5),
]);
const [position] = selectPracticePositions(review, "black");
const uci = { best: "b8c6", second: "d8e7", unranked: "g8f6", game: "g7g6" };
const earlierPositions = game.positions.slice(0, position.move.ply);
const fromReview = (attemptUci: string) =>
  judgeFromReview({ position, attemptUci, earlierPositions });
const checked = (
  attemptUci: string,
  ranked: readonly (readonly [string, number])[],
) =>
  judgeFromCheck({
    position,
    attemptUci,
    analysis: {
      ...position.move.analysisBefore!,
      candidates: ranked.map(([moveUci, value], index) => ({
        rank: index + 1,
        moveUci,
        evaluation: cp(value),
        principalVariationUci: [moveUci],
      })),
      limit: { requested: { kind: "depth", value: 16 }, achievedDepth: 16 },
    },
  });
const summary = (judgement: ReturnType<typeof fromReview>) =>
  practiceLines(position, judgement, judgement?.attempt.moveUci ?? null).map(
    ({ id, line }) => [id, line.moveUci],
  );

describe("lines to explore after a practice position", () => {
  it("compares the best move with the one played when nothing was tried", () => {
    expect(summary(null)).toEqual([
      ["best", uci.best],
      ["game", uci.game],
    ]);
    const [best, played] = practiceLines(position, null, null);
    expect(best.line).toMatchObject({ depth: 12, evaluation: cp(20) });
    expect(best.line.lineUci).toHaveLength(3);
    // The refutation, not merely the bad move itself.
    expect(played.line.lineUci).toEqual([uci.game, "h5e5", "d8e7", "e5h8"]);
  });

  it("adds an answer that differs from both", () => {
    expect(summary(fromReview(uci.second))).toEqual([
      ["attempt", uci.second],
      ["best", uci.best],
      ["game", uci.game],
    ]);
  });

  it("shows an answer once when it is the best move or the game move", () => {
    expect(summary(fromReview(uci.best))).toEqual([
      ["attempt", uci.best],
      ["game", uci.game],
    ]);
    expect(summary(fromReview(uci.game))).toEqual([
      ["best", uci.best],
      ["game", uci.game],
    ]);
  });

  it("never mixes evaluations from a check with shallower ones", () => {
    const judgement = checked(uci.unranked, [
      [uci.unranked, 15],
      [uci.best, 22],
      [uci.game, 640],
    ]);
    const lines = practiceLines(position, judgement, uci.unranked);
    expect(
      lines.map(({ id, line }) => [id, line.evaluation, line.depth]),
    ).toEqual([
      // The check liked this answer better than the review's first choice.
      ["attempt", cp(15), 16],
      ["best", cp(22), 16],
      ["game", cp(640), 16],
    ]);
  });

  it("lists every move once when the game move comes out on top", () => {
    const ranked = [
      [uci.game, -5],
      [uci.best, 10],
      [uci.unranked, 90],
    ] as const;
    expect(summary(checked(uci.unranked, ranked))).toEqual([
      ["attempt", uci.unranked],
      ["best", uci.best],
      ["game", uci.game],
    ]);
  });

  it("claims no answer where the player gave none", () => {
    const judgement = checked(uci.best, [
      [uci.game, -5],
      [uci.best, 10],
    ]);
    expect(
      practiceLines(position, judgement, null).map(({ id }) => id),
    ).toEqual(["best", "game"]);
  });

  it("gives the game line the depth of its own search", () => {
    // The review looked at the next position in a search of its own.
    const { analysisAfter } = position.move;
    const move = {
      ...position.move,
      analysisAfter: {
        ...analysisAfter!,
        limit: { ...analysisAfter!.limit, achievedDepth: 9 },
      },
    };
    expect(
      practiceLines({ ...position, move }, null, null).map(({ line }) => [
        line.moveUci,
        line.depth,
      ]),
    ).toEqual([
      [uci.best, 12],
      [uci.game, 9],
    ]);
  });
});
