import { describe, expect, it } from "vitest";

import { mergeOutcomes, practiceStateOf } from "./practice-outcome";

describe("remembering how practice went", () => {
  const solved = { status: "solved", attempts: 1 } as const;
  const passedOver = { status: "skipped", attempts: 0 } as const;

  it("keeps what is known about a position that was passed over", () => {
    const outcomes = mergeOutcomes({ 7: solved }, { 7: passedOver });
    expect(outcomes).toEqual({ 7: solved });
    expect(practiceStateOf(outcomes, 7)).toBe("solved");
  });

  it("opens a solved position again once a new try has failed", () => {
    for (const latest of [
      { status: "skipped", attempts: 2 },
      { status: "revealed", attempts: 0 },
    ] as const) {
      const outcomes = mergeOutcomes({ 7: solved }, { 7: latest });
      expect(outcomes).toEqual({ 7: latest });
      expect(practiceStateOf(outcomes, 7)).toBe("open");
    }
  });

  it("adds new positions, skipped ones included, without touching its input", () => {
    const known = { 7: solved };
    expect(mergeOutcomes(known, { 9: passedOver })).toEqual({
      7: solved,
      9: passedOver,
    });
    expect(known).toEqual({ 7: solved });
  });
});
