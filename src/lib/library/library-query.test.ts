import { describe, expect, it } from "vitest";

import { libraryEntry } from "@/test-support/library-fixtures";

import type { LibraryEntry } from "./game-library";
import {
  DEFAULT_LIBRARY_QUERY,
  filterLibrary,
  countFilters,
  lastImportedPlayer,
  parseLibraryQuery,
  practiceProgress,
  reviewStatus,
  type LibraryQuery,
} from "./library-query";

const LIBRARY = [
  libraryEntry({
    white: "Alice",
    black: "Bob",
    result: "1-0",
    date: "2026.10.04",
    timeControl: "600",
    game: { playerColor: "white", lastOpenedAt: "2026-10-05T00:00:00.000Z" },
    reviewed: [91, [3], 70, [4, 8]],
  }),
  libraryEntry({
    white: "Carol",
    black: "Alice",
    result: "1-0",
    date: "2026.09.??",
    timeControl: "180+2",
    game: { favorite: true, lastOpenedAt: "2026-10-07T00:00:00.000Z" },
    reviewed: [88, [], 62, [2, 4, 6]],
  }),
  libraryEntry({
    white: "Bob",
    black: "Dan",
    result: "1/2-1/2",
    date: "2025.01.10",
    timeControl: "1/86400",
    game: { lastOpenedAt: "2026-10-06T00:00:00.000Z" },
  }),
  libraryEntry({
    white: "Erin",
    black: "Frank",
    result: "*",
    date: "????.??.??",
    timeControl: "?",
    game: { lastOpenedAt: "2026-10-01T00:00:00.000Z" },
  }),
];

const names = (query: Partial<LibraryQuery>) =>
  filterLibrary(LIBRARY, { ...DEFAULT_LIBRARY_QUERY, ...query }).map(
    ({ game }) => `${game.white.name}-${game.black.name}`,
  );

describe("finding saved games", () => {
  it("shows everything, most recently opened first, by default", () => {
    expect(names({})).toEqual([
      "Carol-Alice",
      "Bob-Dan",
      "Alice-Bob",
      "Erin-Frank",
    ]);
  });

  it("counts what narrows the list, which an order or a blank name does not", () => {
    const count = (query: Partial<LibraryQuery>) =>
      countFilters({ ...DEFAULT_LIBRARY_QUERY, ...query });
    expect(count({})).toBe(0);
    expect(count({ player: "  ", sort: "player" })).toBe(0);
    expect(count({ side: "white" })).toBe(1);
    expect(
      count({ player: "bob", favoritesOnly: true, playedTo: "2026-09-01" }),
    ).toBe(3);
  });

  it("searches both players by any part of the name", () => {
    expect(names({ player: "ALI" })).toEqual(["Carol-Alice", "Alice-Bob"]);
    expect(names({ player: "  bob " })).toEqual(["Bob-Dan", "Alice-Bob"]);
    expect(names({ player: "nobody" })).toEqual([]);
  });

  it("filters by the color the searched player had", () => {
    expect(names({ player: "alice", side: "black" })).toEqual(["Carol-Alice"]);
    expect(names({ player: "alice", side: "white" })).toEqual(["Alice-Bob"]);
  });

  it("filters by the user's own color when nobody is searched for", () => {
    expect(names({ side: "white" })).toEqual(["Alice-Bob"]);
    expect(names({ side: "black" })).toEqual([]);
  });

  it("reads wins and losses from the same player's side", () => {
    expect(names({ player: "alice", result: "won" })).toEqual(["Alice-Bob"]);
    expect(names({ player: "alice", result: "lost" })).toEqual(["Carol-Alice"]);
    // Nobody can say who "won" in a game without a known side.
    expect(names({ result: "won" })).toEqual(["Alice-Bob"]);
    expect(names({ result: "drawn" })).toEqual(["Bob-Dan"]);
    expect(names({ result: "unfinished" })).toEqual(["Erin-Frank"]);
  });

  it("filters by time control class", () => {
    expect(names({ timeClass: "blitz" })).toEqual(["Carol-Alice"]);
    expect(names({ timeClass: "correspondence" })).toEqual(["Bob-Dan"]);
  });

  it("matches partial dates when any day of them is in range", () => {
    expect(names({ playedFrom: "2026-09-15" })).toEqual([
      "Carol-Alice",
      "Alice-Bob",
    ]);
    expect(names({ playedFrom: "2026-10-01" })).toEqual(["Alice-Bob"]);
    expect(names({ playedTo: "2026-09-15" })).toEqual([
      "Carol-Alice",
      "Bob-Dan",
    ]);
    expect(names({ playedFrom: "2026-10-04", playedTo: "2026-10-04" })).toEqual(
      ["Alice-Bob"],
    );
  });

  it("filters by review status and favorites", () => {
    expect(names({ review: "reviewed" })).toEqual(["Carol-Alice", "Alice-Bob"]);
    expect(names({ review: "unreviewed" })).toEqual(["Bob-Dan", "Erin-Frank"]);
    expect(names({ favoritesOnly: true })).toEqual(["Carol-Alice"]);
  });

  it("finds games with something left to practise", () => {
    expect(names({ review: "practice" })).toEqual(["Carol-Alice", "Alice-Bob"]);
    // Alice made no mistakes as White against Bob that are still unsolved.
    const solved = libraryEntry({
      white: "Alice",
      black: "Bob",
      game: { playerColor: "white" },
      reviewed: [91, [3], 70, [4, 8]],
      solved: { 3: "solved" },
    });
    expect(
      filterLibrary([solved], { ...DEFAULT_LIBRARY_QUERY, review: "practice" }),
    ).toEqual([]);
  });

  it("combines filters", () => {
    expect(
      names({ player: "alice", timeClass: "blitz", review: "reviewed" }),
    ).toEqual(["Carol-Alice"]);
  });
});

describe("ordering saved games", () => {
  it("sorts by date played and puts unknown dates last both ways", () => {
    expect(names({ sort: "played-newest" })).toEqual([
      "Alice-Bob",
      "Carol-Alice",
      "Bob-Dan",
      "Erin-Frank",
    ]);
    expect(names({ sort: "played-oldest" })).toEqual([
      "Bob-Dan",
      "Carol-Alice",
      "Alice-Bob",
      "Erin-Frank",
    ]);
  });

  it("sorts by the relevant player's accuracy, unreviewed last", () => {
    expect(names({ player: "alice", sort: "accuracy-lowest" })).toEqual([
      "Carol-Alice",
      "Alice-Bob",
    ]);
    expect(names({ sort: "accuracy-lowest" }).slice(2)).toEqual([
      "Bob-Dan",
      "Erin-Frank",
    ]);
  });

  it("sorts by how much is left to practise", () => {
    expect(names({ sort: "practice-most" }).slice(0, 2)).toEqual([
      "Carol-Alice",
      "Alice-Bob",
    ]);
  });

  it("sorts by player name without regard to case", () => {
    expect(names({ sort: "player" })).toEqual([
      "Alice-Bob",
      "Bob-Dan",
      "Carol-Alice",
      "Erin-Frank",
    ]);
  });

  it("does not reorder the caller's list", () => {
    const before = [...LIBRARY];
    filterLibrary(LIBRARY, { ...DEFAULT_LIBRARY_QUERY, sort: "player" });
    expect(LIBRARY).toEqual(before);
  });
});

describe("whose games were looked up last", () => {
  const imported = (
    white: string,
    black: string,
    game: Partial<LibraryEntry["game"]>,
  ) =>
    libraryEntry({
      white,
      black,
      game: { source: "chesscom", playerColor: "white", ...game },
    });

  it("is the player of the Chess.com game opened last", () => {
    const entries = [
      imported("alice", "bob", { lastOpenedAt: "2026-10-04T12:00:00.000Z" }),
      imported("carol", "dave", {
        lastOpenedAt: "2026-10-06T12:00:00.000Z",
        playerColor: "black",
      }),
      imported("erin", "frank", {
        lastOpenedAt: "2026-10-08T12:00:00.000Z",
        source: "manual-pgn",
      }),
      imported("grace", "heidi", {
        lastOpenedAt: "2026-10-09T12:00:00.000Z",
        playerColor: null,
      }),
    ];
    expect(lastImportedPlayer(entries)).toBe("dave");
    expect(lastImportedPlayer(entries.slice(2))).toBeNull();
  });
});

describe("remembered filters", () => {
  it("come back exactly as they were stored", () => {
    const query: LibraryQuery = {
      player: "bob",
      side: "black",
      result: "won",
      timeClass: "correspondence",
      review: "practice",
      playedFrom: "2026-09-01",
      playedTo: "",
      favoritesOnly: true,
      sort: "accuracy-lowest",
    };
    expect(parseLibraryQuery(JSON.parse(JSON.stringify(query)))).toEqual(query);
  });

  it("lose only the parts that make no sense", () => {
    expect(
      parseLibraryQuery({
        player: 7,
        side: "red",
        result: "won",
        timeClass: null,
        review: "constructor",
        playedFrom: "soon",
        playedTo: "2026-09-01T00:00",
        favoritesOnly: "yes",
        sort: "player",
        unknown: true,
      }),
    ).toEqual({ ...DEFAULT_LIBRARY_QUERY, result: "won", sort: "player" });
  });

  it.each([null, undefined, 3, "text", []])(
    "start over when %j is all there is",
    (stored) => {
      expect(parseLibraryQuery(stored)).toEqual(DEFAULT_LIBRARY_QUERY);
    },
  );
});

describe("library status", () => {
  const reviewed = LIBRARY[0].game;

  it("distinguishes every reason a review may not be available", () => {
    expect(reviewStatus(reviewed)).toBe("reviewed");
    expect(reviewStatus(LIBRARY[2].game)).toBe("none");
    expect(
      reviewStatus({
        ...reviewed,
        review: { ...reviewed.review!, evidenceBytes: null },
      }),
    ).toBe("evicted");
    expect(
      reviewStatus({
        ...reviewed,
        review: { ...reviewed.review!, analysisKey: "old.key" },
      }),
    ).toBe("outdated");
  });

  it("counts only positions that are still part of the practice set", () => {
    const practiced = libraryEntry({
      white: "Alice",
      black: "Bob",
      reviewed: [80, [3, 7, 11], 90, []],
      solved: { 3: "solved", 7: "assisted", 9: "solved", 11: "revealed" },
    });
    expect(practiceProgress(practiced, "white")).toEqual({
      total: 3,
      solved: 2,
      remaining: 1,
    });
    expect(practiceProgress(practiced, "black")).toEqual({
      total: 0,
      solved: 0,
      remaining: 0,
    });
  });

  it("drops a mistake that a deeper check has withdrawn", () => {
    const practiced = libraryEntry({
      white: "Alice",
      black: "Bob",
      reviewed: [80, [3, 7], 90, []],
      solved: { 3: "disputed", 7: "solved" },
    });
    expect(practiceProgress(practiced, "white")).toEqual({
      total: 1,
      solved: 1,
      remaining: 0,
    });
  });

  it("counts inaccuracies only for players who practice them", () => {
    const practiced = libraryEntry({
      white: "Alice",
      black: "Bob",
      reviewed: [80, [3], 90, []],
      solved: { 3: "solved" },
    });
    const query = { ...DEFAULT_LIBRARY_QUERY, review: "practice" as const };
    expect(practiceProgress(practiced, "white")?.remaining).toBe(0);
    expect(filterLibrary([practiced], query)).toEqual([]);
    const everything = { includeInaccuracies: true };
    expect(practiceProgress(practiced, "white", everything)).toEqual({
      total: 2,
      solved: 1,
      remaining: 1,
    });
    expect(filterLibrary([practiced], query, everything)).toEqual([practiced]);
  });

  it("does not count practice from numbers it no longer trusts", () => {
    const outdated = structuredClone(LIBRARY[0]);
    outdated.game.review!.summaryVersion = "older";
    expect(practiceProgress(outdated, "black")).toBeNull();
    expect(practiceProgress(LIBRARY[2], "white")).toBeNull();
  });
});
