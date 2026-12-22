import { describe, expect, it } from "vitest";

import { cp, mate, scriptedReview } from "@/test-support/review-fixtures";

import { selectPracticePositions } from "./practice-positions";
import { recommendPractice } from "./recommendation";

describe("a practice recommendation", () => {
  it("points to the costliest position", () => {
    const { review } = scriptedReview("1. e4 e5 2. Nf3 f6 3. d3 Ke7", [
      cp(20),
      cp(20),
      cp(20),
      [[cp(20), "Nc6"]],
      [[cp(160), "Nxe5"]],
      [[cp(40), "Nc6"]],
      cp(400),
    ]);
    expect(
      recommendPractice(selectPracticePositions(review, "black"), "Bob"),
    ).toBe(
      "Bob has 2 positions worth another look. The costliest was 3... Ke7.",
    );
  });

  it("says what several mistakes had in common, when the evidence shows it", () => {
    const { review } = scriptedReview("1. f3 e5 2. g4 d6 3. e4 Be7 4. Nh3", [
      cp(20),
      cp(20),
      [[cp(20), "e4"]],
      // Black twice walks past a mate in one.
      [[mate(-1), "Qh4#"]],
      cp(-20),
      [[mate(-2), "Qh4+ Ke2 Qf2#"]],
      cp(-20),
      cp(-20),
    ]);
    expect(
      recommendPractice(selectPracticePositions(review, "black"), "Bob"),
    ).toMatch(/^Bob has 2 positions .+ Both missed a forced mate\.$/);
  });

  it("does not invent work when there is none", () => {
    expect(recommendPractice([], "Alice")).toBe(
      "Alice made no mistakes here that call for practice.",
    );
  });
});
