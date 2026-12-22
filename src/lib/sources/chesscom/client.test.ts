import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchChessComPlayerProfile, fetchRecentChessComGames } from "./client";

afterEach(() => vi.unstubAllGlobals());

describe("fetchChessComPlayerProfile", () => {
  it("normalizes only the public identity fields Chessed uses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          username: "Alice",
          avatar: "https://images.chesscomfiles.com/uploads/v1/user/a.png",
          url: "https://www.chess.com/member/alice",
          followers: 999,
          country: "https://api.chess.com/pub/country/US",
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchChessComPlayerProfile("Alice")).resolves.toEqual({
      username: "Alice",
      avatarUrl: "https://images.chesscomfiles.com/uploads/v1/user/a.png",
      profileUrl: "https://www.chess.com/member/alice",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.chess.com/pub/player/Alice",
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  it("normalizes an absent avatar to null and surfaces request failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ username: "Bob" }), { status: 200 }),
        ),
    );
    await expect(fetchChessComPlayerProfile("Bob")).resolves.toMatchObject({
      avatarUrl: null,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response("", { status: 404 })),
    );
    await expect(fetchChessComPlayerProfile("Missing")).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("fetchRecentChessComGames", () => {
  const BASE = "https://api.chess.com/pub/player/alice/games";
  const month = (...endTimes: number[]) => ({
    games: endTimes.map((end_time) => ({
      uuid: `game-${end_time}`,
      end_time,
      white: { username: "Alice", result: "win" },
      black: { username: "Bob", result: "resigned" },
    })),
  });

  /** Answers each address with JSON, or with a bare status code. */
  function stubChessCom(answers: Record<string, object | number>) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const answer = answers[url];
        return typeof answer === "number"
          ? new Response("", { status: answer })
          : new Response(JSON.stringify(answer), { status: 200 });
      }),
    );
  }
  const archives = {
    archives: [`${BASE}/2026/09`, `${BASE}/2026/10`],
  };

  it("lists the latest games first and leaves out a month that fails", async () => {
    stubChessCom({
      [`${BASE}/archives`]: archives,
      [`${BASE}/2026/09`]: 500,
      [`${BASE}/2026/10`]: month(100, 300, 200),
    });
    const { games } = await fetchRecentChessComGames("alice");
    expect(games.map(({ id }) => id)).toEqual([
      "game-300",
      "game-200",
      "game-100",
    ]);
  });

  it("does not present an outage as a player without games", async () => {
    stubChessCom({
      [`${BASE}/archives`]: archives,
      [`${BASE}/2026/09`]: 500,
      [`${BASE}/2026/10`]: 500,
    });
    await expect(fetchRecentChessComGames("alice")).rejects.toMatchObject({
      statusCode: 500,
    });
  });

  it("says who could not be found", async () => {
    stubChessCom({ [`${BASE}/archives`]: 404 });
    await expect(fetchRecentChessComGames("alice")).rejects.toMatchObject({
      statusCode: 404,
      message: "Chess.com has no player with that name.",
    });
  });
});
