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
import { afterEach, describe, expect, it, vi } from "vitest";

import { GameLibrary } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import {
  readReviewSession,
  saveReviewSession,
} from "@/lib/review/session-store";
import { updatePreferences } from "@/lib/settings/preferences";
import {
  brokenStorage,
  unreliableStorage,
} from "@/test-support/broken-storage";
import { cp, scriptedReview } from "@/test-support/review-fixtures";

import { LibraryPage } from "./library-page";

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

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage"));
});

/** Black loses a rook with 2...g6, and there is nothing else to practise. */
const REVIEWED_MOVES = "1. e4 e5 2. Qh5 g6 3. Qxe5+ Qe7 4. Qxh8";
const EVIDENCE = [
  cp(30),
  cp(30),
  cp(-20),
  [[cp(-20), "Nc6 Bc4 g6"] as const],
  cp(700),
  cp(700),
  cp(700),
  cp(700),
];

/** Another game: identical moves would share the review above. */
const OTHER_MOVES = "1. d4 d5 2. c4 e6";

interface Import {
  moves?: string;
  white?: string;
  black?: string;
  result?: string;
  date?: string;
  control?: string;
  /** The Chess.com player whose games were searched. */
  searched?: string;
}

function pgnOf({
  moves = OTHER_MOVES,
  white = "Alice",
  black = "Bob",
  result = "1-0",
  date = "2026.10.04",
  control = "180+2",
}: Import) {
  return `[White "${white}"]\n[Black "${black}"]\n[WhiteElo "1412"]\n[Date "${date}"]\n[Result "${result}"]\n[TimeControl "${control}"]\n\n${moves} ${result}`;
}

async function addGame(library: GameLibrary, options: Import = {}) {
  const { searched, white = "Alice", black = "Bob" } = options;
  const { game } = await library.importGame({
    source: searched ? "chesscom" : "manual-pgn",
    pgn: pgnOf(options),
    createdAt: "2026-10-05T12:00:00.000Z",
    summary: searched
      ? { id: "1", requestedUsername: searched, white, black }
      : undefined,
  });
  return game;
}

async function add(library: GameLibrary, options: Import = {}) {
  return (await addGame(library, options)).id;
}

async function addReviewed(library: GameLibrary, details: Import = {}) {
  const options = { ...details, moves: REVIEWED_MOVES };
  const game = await addGame(library, options);
  const { game: parsed, review } = scriptedReview(pgnOf(options), EVIDENCE);
  await library.saveReview({ game, parsed, review });
  return game.id;
}

/** Every import and change happens one minute after the one before. */
function createLibrary(
  storage: ReturnType<
    typeof createMemoryStorage
  > | null = createMemoryStorage(),
) {
  let minute = 0;
  return new GameLibrary({
    device: storage,
    now: () => new Date(Date.UTC(2026, 9, 5, 12, (minute += 1))),
  });
}

async function open(library: GameLibrary) {
  const view = render(<LibraryPage library={library} />);
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
  return view;
}

const rows = () =>
  within(screen.getByRole("list", { name: "Saved games" })).getAllByRole(
    "listitem",
  );
// Looking elements up by role is slow in jsdom, and these run dozens of times.
const names = () =>
  [...document.querySelectorAll("li[data-game-id] > a")].map((link) =>
    link.getAttribute("aria-label"),
  );
const choose = (label: string, option: string) => {
  const select = screen.getByLabelText<HTMLSelectElement>(label);
  const { value } = [...select.options].find(({ text }) => text === option)!;
  fireEvent.change(select, { target: { value } });
};
const press = async (name: string | RegExp) => {
  const target = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(target);
  });
};

describe("library page", () => {
  it("lists every game with what is known about it, last opened first", async () => {
    const library = createLibrary();
    const first = await add(library, { searched: "bob" });
    await add(library, {
      white: "Carol",
      result: "1/2-1/2",
      date: "????.??.??",
    });
    await open(library);

    expect(names()).toEqual(["Carol vs Bob", "Alice vs Bob"]);
    const [drawn, lost] = rows();
    expect(lost.textContent).toContain("1412");
    expect(lost.textContent).toMatch(/Lost/);
    expect(lost.textContent).toMatch(/Blitz 3\+2/);
    expect(lost.textContent).toMatch(/2026/);
    expect(drawn.textContent).toMatch(/Draw/);
    expect(drawn.textContent).not.toMatch(/2026|\?/);
    expect(
      within(lost).getByRole("link", { name: "Alice vs Bob" }),
    ).toHaveProperty("pathname", `/review/${encodeURIComponent(first)}`);
    expect(screen.getByRole("status").textContent).toBe("2 games");
  });

  it("narrows the list while a name is typed, whatever its case", async () => {
    const library = createLibrary();
    await add(library);
    await add(library, { white: "Carol", black: "Dave" });
    await open(library);
    fireEvent.change(screen.getByRole("searchbox", { name: "Player" }), {
      target: { value: "cARo" },
    });
    expect(names()).toEqual(["Carol vs Dave"]);
    expect(screen.getByRole("status").textContent).toBe("1 of 2 games");
  });

  it("applies every filter and sort order", async () => {
    const library = createLibrary();
    await addReviewed(library, { searched: "bob" });
    await add(library, {
      searched: "bob",
      white: "Bob",
      black: "Carol",
      result: "1-0",
      date: "2026.08.01",
      control: "600",
    });
    await library.setFavorite(await add(library, { white: "Dave" }), true);
    await open(library);
    const mine = "Alice vs Bob";
    const won = "Bob vs Carol";
    const other = "Dave vs Bob";
    expect(names()).toEqual([other, won, mine]);

    const clear = () => fireEvent.click(screen.getByText("Clear filters"));
    for (const [label, option, expected] of [
      ["Color", "White", [won]],
      ["Color", "Black", [mine]],
      ["Result", "Won", [won]],
      ["Result", "Lost", [mine]],
      ["Time control", "Rapid", [won]],
      ["Analysis", "Analyzed", [mine]],
      ["Analysis", "Not analyzed", [other, won]],
      ["Analysis", "Left to practice", [mine]],
    ] as const) {
      choose(label, option);
      expect(names(), `${label}: ${option}`).toEqual(expected);
      clear();
      expect(names()).toHaveLength(3);
    }

    fireEvent.change(screen.getByLabelText("Played to"), {
      target: { value: "2026-08-31" },
    });
    expect(names()).toEqual([won]);
    clear();
    fireEvent.change(screen.getByLabelText("Played from"), {
      target: { value: "2026-09-01" },
    });
    expect(names()).toEqual([other, mine]);
    clear();
    fireEvent.click(screen.getByRole("checkbox", { name: "Favorites only" }));
    expect(names()).toEqual([other]);
    clear();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    choose("Sort by", "Player name");
    expect(names()).toEqual([mine, won, other]);
    // An order hides nothing, so there is nothing to clear.
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("says when games are left out only because their side is unknown", async () => {
    const library = createLibrary();
    await add(library, { searched: "bob", white: "Bob", black: "Carol" });
    await add(library, { white: "Dave", result: "0-1" });
    await add(library, { white: "Erin", result: "1/2-1/2" });
    await open(library);
    const remark = () => screen.queryByText(/left out/)?.textContent ?? null;
    expect(remark()).toBeNull();

    choose("Color", "White");
    expect(names()).toEqual(["Bob vs Carol"]);
    expect(remark()).toMatch(/^2 games are left out/);
    choose("Color", "Any");
    expect(remark()).toBeNull();
    // Nobody won the draw, whoever they are.
    choose("Result", "Lost");
    expect(names()).toEqual([]);
    expect(remark()).toMatch(/^1 game is left out/);
    fireEvent.change(screen.getByRole("searchbox", { name: "Player" }), {
      target: { value: "dave" },
    });
    expect(names()).toEqual(["Dave vs Bob"]);
    expect(remark()).toBeNull();
  });

  it("offers a way back when nothing matches", async () => {
    const library = createLibrary();
    await add(library);
    await open(library);
    choose("Result", "Drawn");
    expect(screen.queryByRole("list", { name: "Saved games" })).toBeNull();
    expect(screen.getByText(/no saved game matches/i)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("0 of 1 game");
    await press("Clear filters");
    expect(names()).toEqual(["Alice vs Bob"]);
  });

  it("says how many filters are in use while they are folded away", async () => {
    const library = createLibrary();
    await add(library);
    await open(library);
    const toggle = screen.getByRole("button", { name: "Filters" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    choose("Result", "Won");
    choose("Analysis", "Not analyzed");
    // The name stays in view, so it is not one of the hidden ones.
    fireEvent.change(screen.getByRole("searchbox", { name: "Player" }), {
      target: { value: "alice" },
    });
    expect(toggle.textContent).toBe("Filters (2)");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("remembers the filters while a review is open", async () => {
    const library = createLibrary();
    await add(library);
    await add(library, { white: "Carol", result: "1/2-1/2" });
    const view = await open(library);
    choose("Result", "Drawn");
    view.unmount();
    await open(library);
    expect(names()).toEqual(["Carol vs Bob"]);
  });

  it("shows how a reviewed game went and leads to its practice", async () => {
    const library = createLibrary();
    const id = await addReviewed(library, { searched: "bob" });
    await add(library, { white: "Carol" });
    await open(library);
    const [unreviewed, reviewed] = rows();
    expect(unreviewed.textContent).toMatch(/Not analyzed yet/);
    expect(unreviewed.textContent).not.toMatch(/%/);
    expect(reviewed.textContent).toMatch(/\d+\.\d%/);
    expect(
      within(reviewed).getByRole("link", { name: "Practice your mistake" }),
    ).toHaveProperty("href", expect.stringContaining(`${id}?side=black`));

    // Solving it anywhere, even in another tab, shows up here.
    await act(async () => {
      await library.recordPractice({
        gameId: id,
        side: "black",
        outcomes: { 4: { status: "solved", attempts: 1 } },
      });
    });
    expect(
      await screen.findByRole("link", { name: "Practice your mistake again" }),
    ).toBeTruthy();
  });

  it("says when a review needs a new analysis", async () => {
    const library = createLibrary();
    await addReviewed(library);
    await library.clearEvidence();
    await open(library);
    expect(rows()[0].textContent).toMatch(/analyze.*again/i);
  });

  it("marks favorites", async () => {
    const library = createLibrary();
    const id = await add(library);
    await open(library);
    const star = screen.getByRole("button", { name: "Favorite Alice vs Bob" });
    expect(star.getAttribute("aria-pressed")).toBe("false");
    await press("Favorite Alice vs Bob");
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Favorite Alice vs Bob" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    expect(await library.getGame(id)).toMatchObject({
      game: { favorite: true },
    });
  });

  it("removes a game and can bring it back with its review and practice", async () => {
    const library = createLibrary();
    const id = await addReviewed(library, { searched: "bob" });
    await library.recordPractice({
      gameId: id,
      side: "black",
      outcomes: { 4: { status: "solved", attempts: 1 } },
    });
    await add(library, { white: "Carol" });
    await open(library);

    await press("Remove Alice vs Bob");
    expect(names()).toEqual(["Carol vs Bob"]);
    expect(await library.getGame(id)).toEqual({ status: "missing" });
    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(document.activeElement).toBe(undo);

    await press("Undo");
    expect(names()).toContain("Alice vs Bob");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Practice your mistake again" }),
    ).toBeTruthy();
  });

  it("brings back several removed games, the last one first", async () => {
    const library = createLibrary();
    for (const white of ["Alice", "Carol", "Dave"]) {
      await add(library, { white });
    }
    await open(library);
    await press("Remove Carol vs Bob");
    await press("Remove Alice vs Bob");
    const undo = () => screen.getByRole("button", { name: "Undo" });
    const about = () =>
      document.getElementById(undo().getAttribute("aria-describedby")!)
        ?.textContent;
    expect(document.activeElement).toBe(undo());
    expect(about()).toBe("Removed Alice vs Bob.");
    await press("Undo");
    expect(names()).toEqual(["Dave vs Bob", "Alice vs Bob"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Alice vs Bob",
    );
    expect(about()).toBe("Removed Carol vs Bob.");
    await press("Undo");
    expect(names()).toEqual(["Dave vs Bob", "Carol vs Bob", "Alice vs Bob"]);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("looks for a restored game only once", async () => {
    const library = createLibrary();
    await add(library);
    await add(library, { white: "Carol" });
    await open(library);
    const player = screen.getByRole("searchbox", { name: "Player" });
    await press("Remove Alice vs Bob");
    fireEvent.change(player, { target: { value: "carol" } });
    await press("Undo");
    expect(names()).toEqual(["Carol vs Bob"]);
    fireEvent.change(player, { target: { value: "" } });
    act(() => player.focus());
    await press("Favorite Carol vs Bob");
    expect(names()).toContain("Alice vs Bob");
    expect(document.activeElement).toBe(player);
  });

  it("does not lose the keyboard focus with a control that is done", async () => {
    const library = createLibrary();
    for (const white of ["Alice", "Carol", "Dave"]) {
      const id = await add(library, { white });
      await library.setFavorite(id, true);
    }
    await open(library);
    const use = async (name: string) => {
      const control = screen.getByRole("button", { name });
      act(() => control.focus());
      await act(async () => {
        fireEvent.click(control);
      });
    };
    const focused = () => document.activeElement?.getAttribute("aria-label");

    // Dismissing leads back to where the removed game was.
    await use("Remove Carol vs Bob");
    await use("Dismiss");
    expect(names()).toEqual(["Dave vs Bob", "Alice vs Bob"]);
    expect(focused()).toBe("Alice vs Bob");

    fireEvent.click(screen.getByLabelText("Favorites only"));
    await use("Favorite Dave vs Bob");
    await waitFor(() => expect(names()).toEqual(["Alice vs Bob"]));
    expect(focused()).toBe("Alice vs Bob");
    await use("Favorite Alice vs Bob");
    await waitFor(() => expect(names()).toEqual([]));
    expect(document.activeElement).toBe(screen.getByRole("status"));

    await use("Clear filters");
    expect(names()).toHaveLength(2);
    expect(document.activeElement).toBe(screen.getByRole("status"));
  });

  it("also removes what this tab remembers of the game", async () => {
    const library = createLibrary();
    const id = await add(library);
    const session = {
      source: "manual-pgn" as const,
      pgn: pgnOf({}),
      createdAt: "2026-10-05T12:00:00.000Z",
    };
    saveReviewSession(id, session);
    await open(library);
    await press("Remove Alice vs Bob");
    // Otherwise the Back button would bring the game back.
    expect(readReviewSession(id)).toBeUndefined();
    await press("Undo");
    expect(readReviewSession(id)).toEqual(session);
  });

  it("says so when the device did not take a change", async () => {
    const { device, faults } = unreliableStorage();
    const library = createLibrary(device);
    await add(library);
    await open(library);
    for (const [name, problem] of [
      ["Favorite Alice vs Bob", /could not be changed/],
      ["Remove Alice vs Bob", /could not be removed/],
    ] as const) {
      faults.left = 1;
      await press(name);
      expect(screen.getByRole("alert").textContent).toMatch(problem);
      expect(names()).toEqual(["Alice vs Bob"]);
    }
  });

  it("does not lose a removed game if the device refuses it back", async () => {
    const { device, faults } = unreliableStorage();
    const library = createLibrary(device);
    const id = await add(library);
    await open(library);
    await press("Remove Alice vs Bob");
    faults.left = Number.POSITIVE_INFINITY;
    await press("Undo");
    expect(names()).toEqual(["Alice vs Bob"]);
    expect(rows()[0].textContent).toMatch(/this tab only/);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    // Even a reload can still open it from here.
    expect(readReviewSession(id)).toMatchObject({ pgn: pgnOf({}) });
  });

  it("offers to remove records that can no longer be read", async () => {
    const storage = createMemoryStorage();
    const library = createLibrary(storage);
    await add(library);
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", { id: "broken", pgn: 7 }),
    );
    await open(library);
    expect(names()).toEqual(["Alice vs Bob"]);
    expect(screen.getByText(/1 saved game is damaged/i)).toBeTruthy();
    await press("Remove it");
    expect(screen.queryByText(/damaged/i)).toBeNull();
    expect((await library.listGames()).unreadable).toEqual([]);
  });

  it("invites to open a first game", async () => {
    await open(createLibrary());
    expect(screen.getByRole("heading", { name: /no games yet/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open a game" })).toHaveProperty(
      "pathname",
      "/",
    );
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("says when games last only as long as the tab", async () => {
    const library = createLibrary(null);
    await add(library);
    await open(library);
    expect(
      await screen.findByText(/until you reload or close this tab/i),
    ).toBeTruthy();
    expect(names()).toEqual(["Alice vs Bob"]);
    expect(rows()[0].textContent).toMatch(/this tab only/i);

    cleanup();
    updatePreferences({ saveGames: false });
    await open(createLibrary());
    expect(screen.getByText(/saving is turned off/i)).toBeTruthy();
  });

  it("does not claim the library is empty when it is out of reach", async () => {
    const library = createLibrary(brokenStorage());
    await open(library);
    expect(
      within(screen.getByRole("alert")).getByRole("heading", { level: 1 })
        .textContent,
    ).toMatch(/cannot be reached/);
    expect(screen.queryByText("No games yet")).toBeNull();
    expect(screen.getByText(/keep this site from storing/)).toBeTruthy();

    // A game opened meanwhile is listed, next to a word about the others.
    cleanup();
    await add(library);
    await open(library);
    expect(names()).toEqual(["Alice vs Bob"]);
    expect(screen.getByText(/saved games cannot be reached/i)).toBeTruthy();
  });

  it.each([
    ["blocked", /allow it to/i],
    ["newer-version", /newer version of Chessed.* reload/i],
    ["timeout", /close other Chessed tabs/i],
    ["failed", /reload this page/i],
  ] as const)(
    "advises what can help when storage is %s",
    async (reason, help) => {
      const library = createLibrary(brokenStorage(reason));
      const { unmount } = await open(library);
      const advice = screen.getByRole("alert").textContent!;
      expect(advice).toMatch(help);
      // Closing tabs is a nuisance, and only one of these is about them.
      expect(/other Chessed tabs/.test(advice)).toBe(reason === "timeout");
      unmount();

      await add(library);
      await open(library);
      expect(screen.getByText(help).textContent).toMatch(
        /only here until then/,
      );
    },
  );

  it("shows a long library in parts", async () => {
    const library = createLibrary();
    for (let index = 0; index < 53; index += 1) {
      await add(library, { white: `Player ${index}` });
    }
    await open(library);
    expect(rows()).toHaveLength(50);
    await press("Show 3 more");
    expect(rows()).toHaveLength(53);
    // On to the first of them, rather than back to the top.
    expect(document.activeElement).toBe(rows()[50].querySelector("a"));
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });
});
