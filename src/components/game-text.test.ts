import { describe, expect, it } from "vitest";

import type { SavedGame } from "@/lib/library/saved-game";

import { describeResult, externalLinkLabel, gameFacts } from "./game-text";

const game = (fields: Partial<SavedGame>) =>
  ({
    result: "*",
    timeClass: null,
    timeControl: null,
    playedOn: null,
    customStart: false,
    ...fields,
  }) as SavedGame;

describe("describing a game in words", () => {
  it.each([
    ["1-0", "White won"],
    ["0-1", "Black won"],
    ["1/2-1/2", "Draw"],
    ["*", "No result"],
  ] as const)("reads the result %s", (result, text) => {
    expect(describeResult(game({ result }), null)).toBe(text);
  });

  it("takes the player's side when it is known", () => {
    expect(describeResult(game({ result: "1-0" }), "white")).toBe("Won");
    expect(describeResult(game({ result: "1-0" }), "black")).toBe("Lost");
    expect(describeResult(game({ result: "1/2-1/2" }), "black")).toBe("Draw");
    expect(describeResult(game({ result: "*" }), "white")).toBe("No result");
  });

  it("lists only what is known", () => {
    expect(
      gameFacts(
        game({
          result: "0-1",
          timeClass: "blitz",
          timeControl: "180+2",
          playedOn: "2026-09-14",
        }),
        "en-US",
      ),
    ).toBe("Blitz 3+2, Sep 14, 2026, Black won");
    expect(gameFacts(game({ customStart: true }), "en-US")).toBe(
      "Custom starting position, No result",
    );
    expect(gameFacts(game({ timeControl: "600" }), "en-US")).toBe(
      "10 min, No result",
    );
  });

  it("names where a link leads", () => {
    expect(externalLinkLabel("https://www.chess.com/game/live/1")).toBe(
      "View on Chess.com",
    );
    expect(externalLinkLabel("https://lichess.org/abcdefgh")).toBe(
      "View on Lichess",
    );
    expect(externalLinkLabel("https://example.org/game")).toBe(
      "View original game",
    );
    expect(externalLinkLabel("https://notchess.com/game")).toBe(
      "View original game",
    );
  });
});
