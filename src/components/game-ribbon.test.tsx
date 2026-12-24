// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { GameRibbon, traceAreas } from "./game-ribbon";

afterEach(cleanup);

describe("the shape of a game", () => {
  it("gives White the area below the line", () => {
    // Level, then winning for White, then winning for Black.
    expect(traceAreas([0, 100, -100])).toEqual([
      "M0 20 L0 10 L50 0 L100 20 L100 20 Z",
    ]);
  });

  it("breaks at positions without evidence instead of bridging them", () => {
    expect(traceAreas([0, 0, null, 50, 50])).toEqual([
      "M0 20 L0 10 L25 10 L25 20 Z",
      "M75 20 L75 5 L100 5 L100 20 Z",
    ]);
  });

  it("draws nothing for a game without moves or evidence", () => {
    expect(traceAreas([])).toEqual([]);
    expect(traceAreas([12])).toEqual([]);
    expect(traceAreas([null, null])).toEqual([]);
  });
});

describe("GameRibbon", () => {
  it("places a mark at the position before each marked move", () => {
    const { container } = render(
      <GameRibbon
        trace={[0, 5, -5, 10, 0]}
        marks={[
          { ply: 2, state: "solved" },
          { ply: 4, state: "open" },
        ]}
      />,
    );
    const marks = [...container.querySelectorAll<HTMLElement>("[data-mark]")];
    expect(marks.map((mark) => [mark.dataset.mark, mark.style.left])).toEqual([
      ["solved", "25%"],
      ["open", "75%"],
    ]);
  });
});
