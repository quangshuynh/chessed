import { describe, expect, it } from "vitest";

import { libraryEntry } from "@/test-support/library-fixtures";

import type { LibraryEntry } from "./game-library";
import { practiceAgenda, taskPosition } from "./practice-agenda";

const opened = (day: number) => `2026-10-0${day}T00:00:00.000Z`;
const names = (entries: readonly LibraryEntry[]) =>
  entries.map(({ game }) => game.white.name);

const MINE = libraryEntry({
  white: "Mine",
  black: "Bob",
  game: { playerColor: "white", lastOpenedAt: opened(3) },
  // The opponent's many mistakes are not the reader's exercise.
  reviewed: [80, [7, 3], 50, [2, 4, 6]],
});
const PASTED = libraryEntry({
  white: "Pasted",
  black: "Dan",
  game: { lastOpenedAt: opened(5) },
  reviewed: [99, [], 70, [2]],
});
const SOLVED = libraryEntry({
  white: "Solved",
  black: "Erin",
  game: { playerColor: "white", lastOpenedAt: opened(6) },
  reviewed: [90, [1], 90, []],
  solved: { 1: "assisted" },
});

describe("practice agenda", () => {
  it("starts with the most recently opened game that has mistakes left", () => {
    const agenda = practiceAgenda([MINE, SOLVED, PASTED], {});
    expect(names(agenda.waiting)).toEqual(["Pasted", "Mine"]);
    expect(names(agenda.solved)).toEqual(["Solved"]);
    expect(agenda.remaining).toBe(3);
    expect(agenda.next).toEqual({ entry: PASTED, side: "black", ply: 2 });
  });

  it("carries on with the position the next sitting shows first", () => {
    const many = libraryEntry({
      white: "Many",
      black: "Bob",
      game: { playerColor: "white" },
      // Costliest first, and one more than fits into a sitting.
      reviewed: [30, [21, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1], 90, []],
    });
    expect(practiceAgenda([many], {}).next?.ply).toBe(3);
    expect(practiceAgenda([MINE], {}).next?.ply).toBe(3);
  });

  it("leaves out games without mistakes or without a review to rely on", () => {
    const clean = libraryEntry({
      white: "Clean",
      black: "Bob",
      reviewed: [99, [], 99, []],
    });
    const unreviewed = libraryEntry({ white: "New", black: "Bob" });
    const outdated: LibraryEntry = {
      ...MINE,
      game: {
        ...MINE.game,
        review: { ...MINE.game.review!, analysisKey: "from-another-engine" },
      },
    };
    const agenda = practiceAgenda([clean, unreviewed, outdated], {});
    expect(agenda).toEqual({
      waiting: [],
      solved: [],
      remaining: 0,
      next: null,
    });
  });

  it("forgets a mistake that a deeper check has withdrawn", () => {
    const withdrawn = libraryEntry({
      white: "Alice",
      black: "Bob",
      game: { playerColor: "white" },
      reviewed: [90, [1], 90, []],
      solved: { 1: "disputed" },
    });
    const agenda = practiceAgenda([withdrawn], {});
    expect(agenda.waiting).toEqual([]);
    expect(agenda.solved).toEqual([]);
  });

  it("counts inaccuracies for players who practice them", () => {
    expect(practiceAgenda([SOLVED], {}).remaining).toBe(0);
    const agenda = practiceAgenda([SOLVED], { includeInaccuracies: true });
    expect(names(agenda.waiting)).toEqual(["Solved"]);
    expect(agenda.next?.ply).toBe(9);
  });

  it("finds the position on the board before the mistake", () => {
    const { next } = practiceAgenda([PASTED], {});
    expect(taskPosition(next!)).toEqual({
      fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      lastMove: { from: "e2", to: "e4" },
    });
    const first = { entry: PASTED, side: "white" as const, ply: 1 };
    expect(taskPosition(first)?.lastMove).toBeNull();
  });

  it("does without a board when a saved game does not have the position", () => {
    expect(taskPosition({ entry: PASTED, side: "black", ply: 40 })).toBeNull();
    const broken = { ...PASTED, game: { ...PASTED.game, pgn: "1. e5" } };
    expect(taskPosition({ entry: broken, side: "black", ply: 2 })).toBeNull();
  });
});
