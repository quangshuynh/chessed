import { describe, expect, it } from "vitest";

import { practiceHref, practiceLabel, practiceOwner } from "./practice-link";

const progress = (total: number, solved: number) => ({
  total,
  solved,
  remaining: total - solved,
});

describe("practice links", () => {
  it.each([
    [1, 0, "Practice your mistake"],
    [3, 0, "Practice your 3 mistakes"],
    [3, 1, "Practice your 2 remaining mistakes"],
    [3, 2, "Practice your 1 remaining mistake"],
    [1, 1, "Practice your mistake again"],
    [3, 3, "Practice your 3 mistakes again"],
  ])("offers %i mistakes with %i solved as %s", (total, solved, label) => {
    expect(practiceLabel(progress(total, solved), "your")).toBe(label);
  });

  it("names whose mistakes they are", () => {
    expect(practiceOwner({ playerColor: "black" }, "black")).toBe("your");
    expect(practiceOwner({ playerColor: "black" }, "white")).toBe("White's");
    expect(practiceOwner({ playerColor: null }, "black")).toBe("Black's");
    expect(practiceLabel(progress(2, 0), "Black's")).toBe(
      "Practice Black's 2 mistakes",
    );
  });

  it("offers nothing without mistakes", () => {
    expect(practiceLabel(progress(0, 0), "your")).toBeNull();
  });

  it("links to one player's side of one game", () => {
    expect(practiceHref("a1b2", "black")).toBe("/practice/a1b2?side=black");
  });
});
