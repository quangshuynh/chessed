// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finalPosition, parsePgnToReviewGame } from "@/lib/chess/pgn";
import { GameLibrary } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import { readReviewSession } from "@/lib/review/session-store";
import type { ChessComRecentGame } from "@/lib/sources/chesscom/types";
import { brokenStorage } from "@/test-support/broken-storage";
import { cp, scriptedReview } from "@/test-support/review-fixtures";

import { HomePage } from "./home-page";

const router = { push: vi.fn<(href: string) => void>() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("react-chessboard", () => ({
  Chessboard: ({
    options,
  }: {
    options: { position: string; boardOrientation: string };
  }) => (
    <div
      data-testid="board"
      data-position={options.position}
      data-orientation={options.boardOrientation}
    />
  ),
}));

beforeEach(() => {
  router.push.mockReset();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
afterEach(() => {
  // A list of found games is meant to outlive the page, but not the test.
  const close = screen.queryByRole("button", { name: "Close" });
  if (close) fireEvent.click(close);
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.dispatchEvent(new StorageEvent("storage"));
});

function createLibrary(device = createMemoryStorage()) {
  let minute = 0;
  return new GameLibrary({
    device,
    now: () => new Date(Date.UTC(2026, 9, 5, 12, (minute += 1))),
  });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}

async function open(library = createLibrary()) {
  const view = render(<HomePage library={library} />);
  await settle();
  return view;
}

const board = () => screen.getByTestId("board").dataset;
const list = (name: string | RegExp) => screen.getByRole("list", { name });
const rows = (name: string | RegExp) =>
  within(list(name)).getAllByRole("listitem");
const heading = (name: string | RegExp) =>
  screen.getByRole("heading", { name });

/** Black drops a rook with 2...g6. */
const ROOK_MOVES = "1. e4 e5 2. Qh5 g6 3. Qxe5+ Qe7 4. Qxh8 Nf6";
const ROOK_EVIDENCE = [
  cp(30),
  cp(30),
  cp(-20),
  [[cp(-20), "Nc6 Bc4 g6"]] as const,
  cp(700),
  cp(700),
  cp(700),
  cp(700),
  cp(700),
];

async function addReviewed(
  library: GameLibrary,
  options: { white: string; black: string; reader?: string; url?: string },
) {
  const { black, reader, url, white } = options;
  const pgn = `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n\n${ROOK_MOVES} 1-0`;
  const { game } = await library.importGame({
    source: reader ? "chesscom" : "manual-pgn",
    pgn,
    createdAt: "2026-10-05T12:00:00.000Z",
    summary: reader
      ? { id: "1", requestedUsername: reader, white, black, url }
      : undefined,
  });
  const { game: parsed, review } = scriptedReview(pgn, ROOK_EVIDENCE);
  await library.saveReview({ game, parsed, review });
  return game;
}

describe("a first visit", () => {
  // Finding squares by role is slow in jsdom, and there are 64 of them.
  const square = (name: string) =>
    document.querySelector(`[role="gridcell"][aria-label^="${name}"]`)!;
  const move = (from: string, to: string) => {
    fireEvent.click(square(from));
    fireEvent.click(square(to));
  };

  it("offers a famous finish that plays like practice does", async () => {
    await open();
    expect(heading(/find the checkmate/i)).toBeTruthy();
    const start = board().position;

    move("b3", "e6");
    expect(screen.getByText(/Qxe6\+ does not force checkmate/)).toBeTruthy();
    expect(board().position).toBe(start);

    move("b3", "b8");
    expect(screen.getByText(/Qb8\+ gives up the queen/)).toBeTruthy();
    // Black's only answer plays itself.
    await waitFor(() => expect(square("b8, black knight")).toBeTruthy());

    move("d1", "d7");
    expect(screen.getByText(/Rd7 is not checkmate/)).toBeTruthy();
    move("d1", "d8");
    expect(heading("Checkmate")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Play it again" }));
    expect(board().position).toBe(start);
    expect(heading(/find the checkmate/i)).toBeTruthy();
  });

  it("can be solved, and started over, without leaving the keyboard", async () => {
    await open();
    const focused = () => document.activeElement!;
    const play = (from: string, to: string) => {
      for (const name of [from, to]) {
        act(() => (square(name) as HTMLElement).focus());
        fireEvent.click(focused());
      }
    };
    act(() => (square("b3") as HTMLElement).focus());
    play("b3", "b8");
    // The board takes no moves until Black has answered, and then goes on.
    await waitFor(() => expect(focused()).toBe(square("b8, black knight")));
    play("d1", "d8");
    const again = screen.getByRole("button", { name: "Play it again" });
    expect(focused()).toBe(again);
    fireEvent.click(again);
    expect(focused()).toBe(square("d8"));
  });

  it("lists nothing it does not have", async () => {
    await open();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("opening a PGN", () => {
  const paste = (text: string) => {
    fireEvent.change(screen.getByRole("textbox", { name: /PGN/ }), {
      target: { value: text },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open PGN in review" }));
  };

  it("saves the game and opens its review", async () => {
    const library = createLibrary();
    await open(library);
    paste('[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5 2. Nf3');
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    const [{ game }] = (await library.listGames()).entries;
    expect(game).toMatchObject({ white: { name: "Alice" }, plyCount: 3 });
    expect(router.push).toHaveBeenCalledWith(`/review/${game.id}`);
  });

  it.each([
    ["1. e4 e5 2. Ke3", /Ke3 is not a legal move/],
    ["  ", /no game in this text/],
    ['[Variant "Atomic"]\n\n1. e4 e5', /This game is Atomic/],
    ["1. e4 {never closed", /not a PGN that Chessed can read/],
  ])("explains what is wrong with %j", async (pgn, problem) => {
    await open();
    paste(pgn);
    expect((await screen.findByRole("alert")).textContent).toMatch(problem);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("does not leave for a page that cannot load without a connection", async () => {
    const connection = vi.spyOn(window.navigator, "onLine", "get");
    connection.mockReturnValue(false);
    const reach = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", reach);
    const library = createLibrary();
    await open(library);
    paste("1. e4 e5 2. Nf3");
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /offline.*in your library/i,
    );
    expect(router.push).not.toHaveBeenCalled();
    expect((await library.listGames()).entries).toHaveLength(1);
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: /PGN/ }).value,
    ).toBe("1. e4 e5 2. Nf3");

    // A Chessed running on this very computer needs no network.
    reach.mockResolvedValue(new Response());
    fireEvent.click(screen.getByRole("button", { name: "Open PGN in review" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    connection.mockRestore();
  });

  const COLLECTION = `[White "Alice"]
[Black "Bob"]
[Date "2026.10.01"]
[Result "1-0"]

1. e4 e5 1-0

[White "Carol"]
[Black "Dave"]
[Result "0-1"]

1. d4 d5 0-1

[White "Erin"]
[Black "Frank"]

1. e4 e5 2. Ke3 *`;

  it("lets the reader choose when there are several games", async () => {
    const library = createLibrary();
    await open(library);
    paste(COLLECTION);
    expect(heading("3 games in this PGN")).toBeTruthy();
    expect(rows("3 games in this PGN")).toHaveLength(3);
    // Nothing is saved until someone picks it.
    expect((await library.listGames()).entries).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Carol vs Dave" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    const { entries } = await library.listGames();
    expect(entries.map(({ game }) => game.white.name)).toEqual(["Carol"]);
  });

  it("reports a broken game where it is listed", async () => {
    await open();
    paste(COLLECTION);
    fireEvent.click(screen.getByRole("button", { name: "Erin vs Frank" }));
    const problem = await screen.findByRole("alert");
    expect(problem.textContent).toMatch(/Ke3 is not a legal move/);
    expect(rows("3 games in this PGN")[2].contains(problem)).toBe(true);
  });

  it("shows where the game pointed at ended", async () => {
    await open();
    paste(COLLECTION);
    const [first, second, broken] = rows("3 games in this PGN");
    expect(board().position).toBe(finalPosition("1. e4 e5")?.fen);
    fireEvent.pointerEnter(second);
    expect(board().position).toBe(finalPosition("1. d4 d5")?.fen);
    fireEvent.focus(within(first).getByRole("button"));
    expect(board().position).toBe(finalPosition("1. e4 e5")?.fen);
    // A game that cannot be replayed has no final position to show.
    fireEvent.pointerEnter(broken);
    expect(screen.queryByTestId("board")).toBeNull();
  });

  it("reads a file in either encoding", async () => {
    const library = createLibrary();
    const { container } = await open(library);
    const bytes = Uint8Array.from(
      '[White "R\u00e9ti"]\n[Black "Bob"]\n\n1. Nf3 d5 2. c4',
      (character) => character.charCodeAt(0),
    );
    const file = new File([bytes], "reti.pgn");
    file.arrayBuffer = async () => bytes.buffer;
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    const [{ game }] = (await library.listGames()).entries;
    expect(game.white.name).toBe("R\u00e9ti");
  });

  it("turns away a file no browser tab should have to read", async () => {
    const { container } = await open();
    const file = new File(["1. e4"], "everything.pgn");
    Object.defineProperty(file, "size", { value: 200 * 1024 * 1024 });
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /larger than 10 MB/,
    );
  });

  it("keeps a game reloadable that only this tab can hold", async () => {
    await open(new GameLibrary({ device: null }));
    paste("1. e4 e5 2. Nf3");
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    const id = router.push.mock.calls[0][0].replace("/review/", "");
    expect(readReviewSession(id)?.pgn).toBe("1. e4 e5 2. Nf3");
  });
});

describe("finding games on Chess.com", () => {
  const chessComGame = (
    id: number,
    options: Partial<ChessComRecentGame> & { opponent?: string } = {},
  ): ChessComRecentGame => {
    const { opponent = `opponent${id}`, ...rest } = options;
    return {
      id: `uuid-${id}`,
      url: `https://www.chess.com/game/live/${id}`,
      pgn: `[White "Alice"]\n[Black "${opponent}"]\n[Result "1-0"]\n\n${ROOK_MOVES} 1-0`,
      white: { username: "Alice", rating: 1500, result: "win" },
      black: { username: opponent, rating: 1490, result: "resigned" },
      playerColor: "white",
      timeControl: "600",
      timeClass: "rapid",
      ...rest,
    };
  };
  const answer = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status });

  const input = () =>
    screen.getByRole<HTMLInputElement>("textbox", {
      name: "Chess.com username",
    });
  const find = (username: string) => {
    fireEvent.change(input(), { target: { value: username } });
    fireEvent.submit(input().form!);
  };

  it("lists recent games and shows which ones are already reviewed", async () => {
    const library = createLibrary();
    const saved = await addReviewed(library, {
      white: "Alice",
      black: "opponent2",
      reader: "Alice",
      url: "https://www.chess.com/game/live/2",
    });
    const fetchMock = vi.fn(async () =>
      answer({ username: "alice", games: [chessComGame(1), chessComGame(2)] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await open(library);
    find("alice");

    // The name is shown the way the player writes it.
    const title = await screen.findByRole("heading", {
      name: "Recent games of Alice",
    });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chesscom/alice/games",
      expect.anything(),
    );
    const [unknown, reviewed] = rows("Recent games of Alice");
    expect(unknown.textContent).toMatch(/Won/);
    expect(unknown.textContent).not.toMatch(/accuracy/);
    expect(reviewed.textContent).toMatch(/accuracy/);

    fireEvent.click(within(reviewed).getByRole("button", { name: /Alice vs/ }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(`/review/${saved.id}`),
    );
    expect((await library.listGames()).entries).toHaveLength(1);
  });

  it("remembers whose side the reader is on", async () => {
    const library = createLibrary();
    vi.stubGlobal("fetch", async () =>
      answer({
        username: "alice",
        games: [chessComGame(3), chessComGame(4, { pgn: undefined })],
      }),
    );
    await open(library);
    find("alice");
    await screen.findByText(/1 game without moves is left out/);
    fireEvent.click(screen.getByRole("button", { name: /Alice vs opponent3/ }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const [{ game }] = (await library.listGames()).entries;
    expect(game).toMatchObject({
      playerColor: "white",
      timeClass: "rapid",
      externalId: "chess.com:live:3",
    });
  });

  it("suggests the player looked up last, without looking anything up", async () => {
    const library = createLibrary();
    await addReviewed(library, {
      white: "Carol",
      black: "Alice",
      reader: "alice",
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await open(library);
    expect(input().value).toBe("Alice");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: "" } });
    expect(input().value).toBe("");
  });

  it.each([
    [
      "the answer of the service",
      async () =>
        answer({ error: "Chess.com has no player with that name." }, 404),
      /no player with that name/,
    ],
    [
      "a lost connection",
      async () => {
        throw new TypeError("Failed to fetch");
      },
      /could not be reached/,
    ],
    [
      "an answer that is not JSON",
      async () => new Response("<html>", { status: 502 }),
      /could not be reached/,
    ],
  ])("passes on %s", async (_, respond, problem) => {
    vi.stubGlobal("fetch", respond);
    await open();
    find("nobody");
    expect((await screen.findByRole("alert")).textContent).toMatch(problem);
  });

  it("asks for a name before looking anything up", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await open();
    find("  ");
    expect(screen.getByRole("alert").textContent).toMatch(/Enter/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when a player has no recent games", async () => {
    vi.stubGlobal("fetch", async () =>
      answer({ username: "quiet", games: [] }),
    );
    await open();
    find("quiet");
    expect(
      await screen.findByText(/quiet has no recent public games/),
    ).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("drops an answer that a newer search has overtaken", async () => {
    const answers: Record<string, (response: Response) => void> = {};
    vi.stubGlobal(
      "fetch",
      (url: string) =>
        new Promise<Response>((resolve) => {
          answers[url] = resolve;
        }),
    );
    await open();
    find("slow");
    find("alice");
    answers["/api/chesscom/alice/games"](
      answer({ username: "alice", games: [chessComGame(5)] }),
    );
    await screen.findByRole("heading", { name: "Recent games of Alice" });
    answers["/api/chesscom/slow/games"](
      answer({
        username: "slow",
        games: [
          chessComGame(6, {
            white: { username: "Slow", result: "win" },
          }),
        ],
      }),
    );
    await settle();
    expect(heading("Recent games of Alice")).toBeTruthy();
  });

  it("forgets a broken game's message with the next search", async () => {
    const broken = { pgn: '[White "Alice"]\n\n1. e4 e5 2. Ke3' };
    vi.stubGlobal("fetch", async () =>
      answer({
        username: "alice",
        games: [chessComGame(8, broken), chessComGame(9)],
      }),
    );
    await open();
    find("alice");
    fireEvent.click(await screen.findByRole("button", { name: /opponent8/ }));
    await screen.findByRole("alert");

    vi.stubGlobal("fetch", async () =>
      answer({ username: "alice", games: [chessComGame(9), chessComGame(10)] }),
    );
    find("alice");
    await screen.findByRole("button", { name: /opponent10/ });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("still has the list when the reader comes back from a review", async () => {
    vi.stubGlobal("fetch", async () =>
      answer({ username: "alice", games: [chessComGame(7)] }),
    );
    const first = await open();
    find("alice");
    await screen.findByRole("heading", { name: "Recent games of Alice" });
    first.unmount();
    await open();
    expect(rows("Recent games of Alice")).toHaveLength(1);
    expect(input().value).toBe("alice");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("list")).toBeNull();
    // Whoever closed it by keyboard goes on from the top of the page.
    expect(document.activeElement).toBe(heading(/Review your chess games/));
  });
});

describe("coming back", () => {
  it("shows what to practice next and the latest games", async () => {
    const library = createLibrary();
    for (const [index, opponent] of [..."ABCDEFG"].entries()) {
      const pgn = `[White "Alice"]\n[Black "${opponent}"]\n[Round "${index}"]\n\n1. d4 d5 2. c4`;
      await library.importGame({
        source: "manual-pgn",
        pgn,
        createdAt: "2026-10-05T12:00:00.000Z",
      });
    }
    await addReviewed(library, {
      white: "Bob",
      black: "Alice",
      reader: "Alice",
    });
    await open(library);

    expect(heading("Your mistakes against Bob")).toBeTruthy();
    const { positions } = parsePgnToReviewGame(ROOK_MOVES);
    expect(board()).toMatchObject({
      position: positions[3],
      orientation: "black",
    });
    expect(rows("Recent games")).toHaveLength(5);
    expect(
      screen.getByRole("link", { name: "All 8 games" }).getAttribute("href"),
    ).toBe("/library");
    expect(screen.queryByRole("heading", { name: /checkmate/i })).toBeNull();
  });

  it("falls back to the last game when there is nothing to practice", async () => {
    const library = createLibrary();
    await library.importGame({
      source: "manual-pgn",
      pgn: '[White "Alice"]\n[Black "Bob"]\n\n1. d4 d5 2. c4',
      createdAt: "2026-10-05T12:00:00.000Z",
    });
    await open(library);
    expect(board().position).toBe(finalPosition("1. d4 d5 2. c4")?.fen);
    expect(rows("Recent games")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /^All/ })).toBeNull();
  });

  it("can still open games when the saved ones cannot be read", async () => {
    await open(createLibrary(brokenStorage()));
    expect(screen.getByText(/saved games cannot be reached/i)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: /PGN/ }), {
      target: { value: "1. e4 e5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open PGN in review" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
  });
});
