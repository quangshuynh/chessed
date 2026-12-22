// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GameLibrary } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import { readPreferences } from "@/lib/settings/preferences";
import { brokenStorage } from "@/test-support/broken-storage";
import { cp, scriptedReview } from "@/test-support/review-fixtures";

import { PracticeOverview } from "./practice-overview";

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

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage"));
});

/** Black drops a rook with 2...g6; White's 4.a3 is merely inaccurate. */
const ROOK = {
  moves: "1. e4 e5 2. Qh5 g6 3. Qxe5+ Qe7 4. a3 Qxe5",
  evidence: [
    cp(30),
    cp(30),
    cp(-20),
    [[cp(-20), "Nc6 Bc4 g6"]] as const,
    cp(700),
    cp(700),
    [[cp(700), "Qxh8 Nf6"]] as const,
    cp(560),
    cp(560),
  ],
};
/** Two blunders by White and none by Black. */
const KING_WALK = {
  moves: "1. e4 e5 2. Ke2 d5 3. Kf3 Nf6",
  evidence: [
    cp(30),
    cp(30),
    [[cp(30), "Nf3 Nc6"]] as const,
    cp(-250),
    [[cp(-250), "exd5 Qxd5"]] as const,
    cp(-900),
    cp(-900),
  ],
};
const QUIET = {
  moves: "1. d4 d5 2. c4 e6",
  evidence: [cp(20), cp(20), cp(20), cp(20), cp(20)],
};

function createLibrary() {
  let minute = 0;
  return new GameLibrary({
    device: createMemoryStorage(),
    now: () => new Date(Date.UTC(2026, 9, 5, 12, (minute += 1))),
  });
}

async function add(
  library: GameLibrary,
  { evidence, moves }: { moves: string; evidence: readonly unknown[] },
  options: {
    white?: string;
    black?: string;
    reader?: string;
    reviewed?: boolean;
  } = {},
) {
  const { black = "Bob", reader, reviewed = true, white = "Alice" } = options;
  const pgn = `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n\n${moves} 1-0`;
  const { game } = await library.importGame({
    source: reader ? "chesscom" : "manual-pgn",
    pgn,
    createdAt: "2026-10-05T12:00:00.000Z",
    summary: reader
      ? { id: "1", requestedUsername: reader, white, black }
      : undefined,
  });
  if (reviewed) {
    const { game: parsed, review } = scriptedReview(
      pgn,
      evidence as Parameters<typeof scriptedReview>[1],
    );
    await library.saveReview({ gameId: game.id, parsed, review });
  }
  return game.id;
}

async function open(library: GameLibrary) {
  render(<PracticeOverview library={library} />);
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}

const heading = () =>
  screen.getByRole("heading", { level: 1 }).textContent ?? "";
const link = (name: string | RegExp) =>
  screen.getByRole<HTMLAnchorElement>("link", { name });

describe("practice overview", () => {
  it("puts the next unsolved position on the board", async () => {
    const library = createLibrary();
    await add(library, KING_WALK, { white: "Carol" });
    const id = await add(library, ROOK, { reader: "bob" });
    await open(library);

    expect(heading()).toBe("Practice");
    expect(
      screen.getByText("3 mistakes left to solve in 2 games."),
    ).toBeTruthy();
    const board = screen.getByTestId("board");
    expect(board.dataset.position).toBe(
      "rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2",
    );
    expect(board.dataset.orientation).toBe("black");
    expect(
      screen.getByRole("heading", { name: "Your mistakes against Alice" }),
    ).toBeTruthy();
    const start = link("Practice your mistake");
    expect(start.className).toContain("button-primary");
    expect(start.pathname + start.search).toBe(`/practice/${id}?side=black`);
  });

  it("lists the other games below, each with its own practice", async () => {
    const library = createLibrary();
    await add(library, ROOK, { white: "Carol" });
    await add(library, KING_WALK, { reader: "alice" });
    const solved = await add(library, ROOK, { white: "Dave", reader: "bob" });
    await library.recordPractice({
      gameId: solved,
      side: "black",
      outcomes: { 4: { status: "assisted", attempts: 2 } },
    });
    await add(library, QUIET, { white: "Erin" });
    await add(library, QUIET, { white: "Frank", reviewed: false });
    await open(library);

    const more = screen.getByRole("list", { name: "More games to practice" });
    expect(within(more).getAllByRole("listitem")).toHaveLength(1);
    expect(more.textContent).toMatch(/Carol/);
    expect(
      within(more).getByRole("link", { name: "Practice Black's mistake" }),
    ).toBeTruthy();
    const done = screen.getByRole("list", { name: "Solved" });
    expect(done.textContent).toMatch(/Dave/);
    expect(
      within(done).getByRole("link", { name: "Practice your mistake again" }),
    ).toBeTruthy();
    expect(screen.queryByText(/Erin|Frank/)).toBeNull();
  });

  it("offers both players when nobody can say who is reading", async () => {
    const library = createLibrary();
    await library.importGame({
      source: "manual-pgn",
      pgn: "1. e4 *",
      createdAt: "2026-10-05T12:00:00.000Z",
    });
    const both = {
      moves: "1. e4 e5 2. Ke2 g6 3. Kf3 Nf6",
      evidence: [
        cp(30),
        cp(30),
        [[cp(30), "Nf3 Nc6"]],
        [[cp(-250), "d5 d3"]],
        cp(30),
        cp(30),
        cp(30),
      ],
    };
    await add(library, both);
    await open(library);
    expect(
      screen.getByRole("heading", { name: "Alice's mistakes against Bob" }),
    ).toBeTruthy();
    expect(link("Practice White's mistake").className).toMatch(/primary/);
    expect(link("Practice Black's mistake").className).not.toMatch(/primary/);
  });

  it("explains where exercises come from before there are any games", async () => {
    await open(createLibrary());
    expect(heading()).toMatch(/moves you missed/i);
    expect(link("Open a game").pathname).toBe("/");
    expect(screen.queryByTestId("board")).toBeNull();
  });

  it("asks for a review when no saved game has one", async () => {
    const library = createLibrary();
    await add(library, ROOK, { reviewed: false });
    await open(library);
    expect(heading()).toBe("Nothing to practice yet");
    expect(screen.getByText(/analyze/i)).toBeTruthy();
    expect(link("Choose a game").pathname).toBe("/library");
  });

  it("can turn to inaccuracies when there are no bigger mistakes", async () => {
    const library = createLibrary();
    await add(library, ROOK, { reader: "alice" });
    await open(library);
    expect(heading()).toBe("No mistakes to practice");
    fireEvent.click(
      screen.getByRole("button", { name: "Practice inaccuracies too" }),
    );
    expect(readPreferences().practiceInaccuracies).toBe(true);
    expect(await screen.findByTestId("board")).toBeTruthy();
    expect(heading()).toBe("Practice");
  });

  it("says so when everything is solved and lets it be repeated", async () => {
    const library = createLibrary();
    const id = await add(library, ROOK, { reader: "bob" });
    await library.recordPractice({
      gameId: id,
      side: "black",
      outcomes: { 4: { status: "solved", attempts: 1 } },
    });
    await open(library);
    expect(heading()).toBe("Every mistake is solved");
    expect(link("Practice your mistake again")).toBeTruthy();
    expect(link("Choose a game").pathname).toBe("/library");
  });

  it("does without the board when the saved game is damaged", async () => {
    const storage = createMemoryStorage();
    const library = new GameLibrary({ device: storage });
    const id = await add(library, ROOK, { reader: "bob" });
    await storage.transact(["games"], "readwrite", async (tx) => {
      const game = (await tx.get("games", id)) as object;
      await tx.put("games", { ...game, pgn: "not a game" });
    });
    await open(library);
    expect(heading()).toBe("Practice");
    expect(screen.queryByTestId("board")).toBeNull();
    expect(link("Practice your mistake")).toBeTruthy();
  });

  it("does not claim there are no games when they are out of reach", async () => {
    await open(new GameLibrary({ device: brokenStorage() }));
    expect(
      within(screen.getByRole("alert")).getByRole("heading", { level: 1 })
        .textContent,
    ).toMatch(/cannot be reached/);
    expect(screen.getAllByRole("heading")).toHaveLength(1);
  });
});
