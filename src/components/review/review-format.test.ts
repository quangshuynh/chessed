import { describe, expect, it } from "vitest";

import type { OrdinaryMoveClassification } from "@/lib/review/classification";
import type { EvaluationGraphPoint } from "@/lib/review/evaluation-graph";
import type { ReviewMove } from "@/lib/review/game-review";

import {
  formatAccuracy,
  formatAccuracyCoverage,
  formatGraphPointValue,
  moveLabel,
} from "./review-format";

function graphPoint(
  overrides: Partial<EvaluationGraphPoint>,
): EvaluationGraphPoint {
  return {
    positionIndex: 1,
    ply: 1,
    moveNumber: 1,
    player: "white",
    san: "e4",
    label: "1. e4",
    evaluation: null,
    terminal: null,
    displayValue: null,
    ...overrides,
  };
}

const ordinary = (classification: OrdinaryMoveClassification) =>
  ({ status: "classified", classification }) as ReviewMove["classification"];

describe("review presentation formatting", () => {
  it.each([
    [96.94, "96.9%"],
    [100, "100.0%"],
    [0, "0.0%"],
    [null, null],
  ])("formats accuracy %s with consistent precision", (value, expected) => {
    expect(formatAccuracy(value)).toBe(expected);
  });

  it("formats complete and partial coverage without inventing confidence", () => {
    expect(
      formatAccuracyCoverage({
        value: 96.9,
        scoredMoveCount: 40,
        unavailableMoveCount: 0,
      }),
    ).toBe("40 scored");
    expect(
      formatAccuracyCoverage({
        value: 96.9,
        scoredMoveCount: 40,
        unavailableMoveCount: 1,
      }),
    ).toBe("40 scored · 1 unavailable");
  });

  it.each([
    ["best", "Best"],
    ["good", "Good"],
    ["inaccuracy", "Inaccuracy"],
    ["mistake", "Mistake"],
    ["blunder", "Blunder"],
  ] as const)("labels the %s ordinary classification", (value, expected) => {
    expect(
      moveLabel({
        classification: ordinary(value),
        specialClassification: null,
      }).text,
    ).toBe(expected);
  });

  it.each([
    ["great", "Great"],
    ["brilliant", "Brilliant"],
    ["miss", "Miss"],
  ] as const)(
    "shows the %s label instead of the ordinary one",
    (value, expected) => {
      const specialClassification = {
        classification: value,
      } as ReviewMove["specialClassification"];
      expect(
        moveLabel({
          classification: ordinary("blunder"),
          specialClassification,
        }),
      ).toEqual({ key: value, text: expected });
    },
  );

  it("admits that a move without evidence has no label", () => {
    expect(
      moveLabel({
        classification: {
          status: "unavailable",
          reason: "missing-after-analysis",
        },
        specialClassification: null,
      }),
    ).toEqual({ key: "unavailable", text: "Unavailable" });
  });

  it("reports a graph point's semantic value, never its bounded plot value", () => {
    expect(
      formatGraphPointValue(
        graphPoint({
          evaluation: { kind: "mate", perspective: "white", moves: 3 },
          displayValue: 10,
        }),
      ),
    ).toBe("M3");
    expect(
      formatGraphPointValue(
        graphPoint({
          evaluation: { kind: "mate", perspective: "white", moves: -2 },
          displayValue: -10,
        }),
      ),
    ).toBe("-M2");
    expect(
      formatGraphPointValue(
        graphPoint({
          evaluation: { kind: "centipawns", perspective: "white", value: 4200 },
          displayValue: 10,
        }),
      ),
    ).toBe("+42.00");
  });

  it("names a terminal graph point by its outcome and a missing one as unavailable", () => {
    expect(
      formatGraphPointValue(
        graphPoint({
          terminal: { reason: "checkmate", winner: "black" },
          displayValue: -10,
        }),
      ),
    ).toBe("Checkmate");
    expect(
      formatGraphPointValue(
        graphPoint({
          terminal: { reason: "threefold-repetition", winner: null },
          displayValue: 0,
        }),
      ),
    ).toBe("Draw by threefold repetition");
    expect(formatGraphPointValue(graphPoint({}))).toBe("Unavailable");
  });
});
