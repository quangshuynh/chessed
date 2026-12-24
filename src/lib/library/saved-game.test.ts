import { describe, expect, it } from "vitest";

import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import type { ReviewSessionPayload } from "@/lib/review/session-store";

import {
  createSavedGame,
  mergeDuplicateImport,
  parseSavedGame,
  previewImport,
  recoverSavedGame,
  type SavedGame,
} from "./saved-game";

const NOW = "2026-10-04T12:00:00.000Z";
const LATER = "2026-10-09T08:30:00.000Z";

const MANUAL_PGN = `[Event "Club championship"]
[Date "2026.10.04"]
[White "Alice"]
[Black "Bob"]
[WhiteElo "1510"]
[Result "1-0"]
[TimeControl "600+5"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`;

function create(
  payload: Partial<ReviewSessionPayload> & { pgn: string },
  now = NOW,
): SavedGame {
  return createSavedGame({
    payload: { source: "manual-pgn", createdAt: now, ...payload },
    game: parsePgnToReviewGame(payload.pgn),
    now,
  });
}

const CHESSCOM_PAYLOAD: ReviewSessionPayload = {
  source: "chesscom",
  pgn: `[White "Alice"]\n[Black "Bob"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`,
  createdAt: NOW,
  summary: {
    id: "uuid-1",
    requestedUsername: "BOB",
    white: "Alice",
    black: "bob",
    whiteRating: 1200,
    blackRating: 1250,
    timeControl: "180+2",
    timeClass: "blitz",
    date: "2026-10-03T21:15:00.000Z",
    url: "https://www.chess.com/game/live/42",
  },
};

describe("saved game creation", () => {
  it("describes a pasted PGN from its own tags", () => {
    expect(create({ pgn: MANUAL_PGN })).toMatchObject({
      source: "manual-pgn",
      url: null,
      externalId: null,
      white: { name: "Alice", rating: 1510 },
      black: { name: "Bob", rating: null },
      result: "1-0",
      playerColor: null,
      timeControl: "600+5",
      timeClass: "rapid",
      playedOn: "2026-10-04",
      plyCount: 7,
      customStart: false,
      importedAt: NOW,
      lastOpenedAt: NOW,
      favorite: false,
      review: null,
    });
  });

  it("knows which side the searched Chess.com player had", () => {
    expect(create(CHESSCOM_PAYLOAD)).toMatchObject({
      source: "chesscom",
      url: "https://www.chess.com/game/live/42",
      externalId: "chess.com:live:42",
      black: { name: "bob", rating: 1250 },
      playerColor: "black",
      result: "0-1",
      timeClass: "blitz",
      playedOn: "2026-10-03",
    });
  });

  it("claims no side it cannot vouch for", () => {
    const { summary } = CHESSCOM_PAYLOAD;
    const searched = (requestedUsername: string) =>
      create({
        ...CHESSCOM_PAYLOAD,
        summary: { ...summary!, requestedUsername },
      }).playerColor;
    expect(searched(" alice ")).toBe("white");
    expect(searched("SomeoneElse")).toBeNull();
    // A name in a pasted PGN says nothing about who is reading it.
    expect(
      create({ ...CHESSCOM_PAYLOAD, source: "manual-pgn" }).playerColor,
    ).toBeNull();
  });

  it("keeps the exact custom starting position and final position", () => {
    const saved = create({
      pgn: `[SetUp "1"]\n[FEN "8/P6k/8/8/8/8/7K/8 w - - 0 40"]\n\n40. a8=N *`,
    });
    expect(saved).toMatchObject({
      startingFen: "8/P6k/8/8/8/8/7K/8 w - - 0 40",
      finalFen: "N7/7k/8/8/8/8/7K/8 b - - 0 40",
      customStart: true,
      white: { name: "White", rating: null },
      black: { name: "Black", rating: null },
      result: "*",
      playedOn: null,
    });
  });

  it.each([
    ["2026.10.??", "2026-10"],
    ["2026.??.??", "2026"],
    ["????.??.??", null],
    ["2026.13.40", "2026"],
    ["4 October", null],
  ])("keeps only the known part of the date %s", (tag, expected) => {
    expect(create({ pgn: `[Date "${tag}"]\n\n1. e4 *` }).playedOn).toBe(
      expected,
    );
  });

  it("infers a decisive result from checkmate when the tag is missing", () => {
    expect(create({ pgn: "1. f3 e5 2. g4 Qh4#" }).result).toBe("0-1");
    expect(create({ pgn: `[Result "nonsense"]\n\n1. e4 e5 *` }).result).toBe(
      "*",
    );
  });

  it("drops links that are not web addresses", () => {
    const payload = structuredClone(CHESSCOM_PAYLOAD);
    payload.summary!.url = "javascript:alert(1)";
    expect(create(payload).url).toBeNull();
  });
});

describe("previewing an import", () => {
  const manual = (pgn: string): ReviewSessionPayload => ({
    source: "manual-pgn",
    pgn,
    createdAt: NOW,
  });

  it.each([
    ["a pasted PGN", manual(MANUAL_PGN)],
    ["a Chess.com game", CHESSCOM_PAYLOAD],
    [
      "a Lichess export",
      manual(
        '[White "Alice"]\n[Black "Bob"]\n[Site "https://lichess.org/abcdefgh"]\n[UTCDate "2026.09.??"]\n[Result "1/2-1/2"]\n\n1. e4 1/2-1/2',
      ),
    ],
    ["moves without tags", manual("1. e4 e5")],
  ])("states what the saved record of %s will", (_, payload) => {
    expect(create(payload)).toMatchObject(previewImport(payload));
  });

  it("needs no legal moves, so a long list is quick to show", () => {
    expect(
      previewImport(manual('[White "Alice"]\n[Result "0-1"]\n\n1. Ke4 0-1')),
    ).toMatchObject({ white: { name: "Alice" }, result: "0-1" });
  });
});

describe("duplicate imports", () => {
  it("keeps the user's own state and fills in only what was missing", () => {
    const pgn = `[Link "https://www.chess.com/game/live/42"]\n${CHESSCOM_PAYLOAD.pgn}`;
    const first: SavedGame = {
      ...create({ pgn }),
      favorite: true,
    };
    const again = create(CHESSCOM_PAYLOAD, LATER);
    expect(again.id).toBe(first.id);

    const merged = mergeDuplicateImport(first, again);
    expect(merged).toMatchObject({
      id: first.id,
      pgn: first.pgn,
      favorite: true,
      importedAt: NOW,
      lastOpenedAt: LATER,
      source: "chesscom",
      playerColor: "black",
      white: { name: "Alice", rating: 1200 },
      timeClass: "blitz",
    });
  });

  it("follows the player searched for last, and keeps the side otherwise", () => {
    const seenAsWhite: SavedGame = {
      ...create(CHESSCOM_PAYLOAD),
      playerColor: "white",
    };
    const seenAsBlack = create(CHESSCOM_PAYLOAD);
    expect(seenAsBlack.playerColor).toBe("black");
    expect(mergeDuplicateImport(seenAsWhite, seenAsBlack).playerColor).toBe(
      "black",
    );
    expect(
      mergeDuplicateImport(seenAsWhite, { ...seenAsBlack, playerColor: null })
        .playerColor,
    ).toBe("white");
  });
});

describe("reading saved games back", () => {
  const valid = create({ pgn: MANUAL_PGN });

  it("accepts its own records", () => {
    expect(parseSavedGame(structuredClone(valid))).toEqual(valid);
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["text", "game"],
    ["an array", []],
    ["a missing PGN", { ...valid, pgn: undefined }],
    ["an empty PGN", { ...valid, pgn: "" }],
    ["a numeric id", { ...valid, id: 7 }],
    ["a broken player", { ...valid, white: "Alice" }],
    ["a NaN rating", { ...valid, white: { name: "Alice", rating: NaN } }],
    ["an unknown result", { ...valid, result: "2-0" }],
    ["an unknown side", { ...valid, playerColor: "green" }],
    ["an unknown time class", { ...valid, timeClass: "hyper" }],
    ["a negative length", { ...valid, plyCount: -1 }],
    ["an unreadable timestamp", { ...valid, importedAt: "yesterday" }],
    ["a script link", { ...valid, url: "javascript:alert(1)" }],
  ])("rejects %s", (_name, value) => {
    expect(parseSavedGame(value)).toBeNull();
  });

  it("rebuilds a damaged record without giving up what the reader added", () => {
    const saved: SavedGame = {
      ...create(CHESSCOM_PAYLOAD),
      favorite: true,
      playerColor: "white",
    };
    const damaged = {
      ...saved,
      timeClass: "hourglass",
      black: "bob",
      plyCount: 400,
      startingFen: "nowhere",
      addedByALaterRelease: 1,
    };
    expect(recoverSavedGame(damaged, LATER)).toEqual({
      ...saved,
      timeClass: null,
      black: { name: "Bob", rating: null },
    });
  });

  it("does not rebuild a record that belongs to another game", () => {
    expect(recoverSavedGame({ ...valid, pgn: "1. d4 *" }, LATER)).toBeNull();
    expect(recoverSavedGame({ ...valid, id: "other" }, LATER)).toBeNull();
    expect(recoverSavedGame({ ...valid, pgn: "1. e5 *" }, LATER)).toBeNull();
    expect(recoverSavedGame("game", LATER)).toBeNull();
  });

  it("gives up a broken review summary, not the game it belongs to", () => {
    const favorite = { ...valid, favorite: true };
    expect(parseSavedGame({ ...favorite, review: { key: 1 } })).toEqual({
      ...favorite,
      review: null,
    });
  });
});
