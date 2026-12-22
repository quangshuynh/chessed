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
import type { LibraryStorage } from "@/lib/library/storage";
import type {
  EngineAnalyzer,
  EngineFactory,
  PositionAnalysis,
  PositionAnalysisRequest,
} from "@/lib/review/interfaces";
import { updatePreferences } from "@/lib/settings/preferences";
import { unreliableStorage } from "@/test-support/broken-storage";
import { cp, scriptedReview, uciLine } from "@/test-support/review-fixtures";

import { PracticePage } from "./practice-page";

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

/**
 * Black blunders a rook with 2...g6 and errs again with 5...Kd8. White's 5.a3
 * is merely inaccurate.
 */
const PGN =
  '[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 g6 3. Qxe5+ Qe7 4. Qxh8 Nf6 5. a3 Kd8 1-0';
const { game: parsed, review } = scriptedReview(PGN, [
  cp(30),
  cp(30),
  cp(-20),
  [
    [cp(-20), "Nc6 Bc4 g6"],
    [cp(-15), "Qe7 Nc3 Nf6"],
    [cp(35), "d6 Bc4 Qe7"],
  ],
  [[cp(700), "Qxe5+ Qe7 Qxh8"]],
  cp(700),
  cp(700),
  cp(700),
  [[cp(300), "Nc3 d5"]],
  [[cp(235), "Qxe4+ Kd1"]],
  cp(900),
]);
const FEN = parsed.positions[3];
const SECOND_FEN = parsed.positions[9];

function createLibrary(device: LibraryStorage | null = createMemoryStorage()) {
  return new GameLibrary({ device });
}

async function reviewedGame(library: GameLibrary, player?: string) {
  const { game } = await library.importGame({
    source: player ? "chesscom" : "manual-pgn",
    pgn: PGN,
    createdAt: "2026-10-04T12:00:00.000Z",
    summary: player
      ? { id: "1", requestedUsername: player, white: "Alice", black: "Bob" }
      : undefined,
  });
  await library.saveReview({ game, parsed, review });
  return game.id;
}

type Ranking = Record<string, number>;

/** A deeper look that agrees with the review about every mistake. */
const CONFIRMED: Ranking = {
  [uciLine(FEN, "Nc6")[0]]: -20,
  [uciLine(FEN, "g6")[0]]: 700,
  [uciLine(SECOND_FEN, "Qxe4+")[0]]: 235,
  [uciLine(SECOND_FEN, "Kd8")[0]]: 900,
  [uciLine(parsed.positions[8], "Nc3")[0]]: 300,
  [uciLine(parsed.positions[8], "a3")[0]]: 235,
};

/** An engine that ranks exactly the moves it is asked about. */
function rankingEngine(changes: Ranking) {
  const ranking = { ...CONFIRMED, ...changes };
  const analyzePosition = vi.fn(
    async (request: PositionAnalysisRequest): Promise<PositionAnalysis> => {
      const better = request.fen.split(" ")[1] === "w" ? -1 : 1;
      const moves = (request as { searchMoves?: string[] }).searchMoves ?? [
        Object.keys(changes)[0],
      ];
      const candidates = moves
        .map((moveUci) => ({
          moveUci,
          evaluation: cp(ranking[moveUci] ?? 0),
          principalVariationUci: [moveUci],
        }))
        .sort(
          (left, right) =>
            better *
            ((ranking[left.moveUci] ?? 0) - (ranking[right.moveUci] ?? 0)),
        )
        .map((candidate, index) => ({ rank: index + 1, ...candidate }));
      return {
        fen: request.fen,
        evaluation: candidates[0].evaluation,
        bestMoveUci: candidates[0].moveUci,
        principalVariationUci: candidates[0].principalVariationUci,
        candidates,
        limit: { requested: request.limit!, achievedDepth: 16 },
        engine: { name: "Stockfish 18 Lite WASM", version: "18" },
      };
    },
  );
  return { analyzePosition, dispose: vi.fn() } satisfies EngineAnalyzer;
}

function open(
  library: GameLibrary,
  id: string,
  options: {
    side?: "white" | "black";
    engine?: EngineAnalyzer;
    onStart?: (options: Parameters<EngineFactory>[0]) => void;
    reviewRunner?: typeof import("@/lib/analysis/review-game").reviewGame;
  } = {},
) {
  const engine = options.engine ?? rankingEngine({});
  return render(
    <PracticePage
      gameId={id}
      side={options.side}
      library={library}
      sessionReader={() => undefined}
      analyzerFactory={(started) => {
        options.onStart?.(started);
        return engine;
      }}
      reviewRunner={options.reviewRunner ?? vi.fn()}
      soundPlayer={vi.fn()}
    />,
  );
}

const board = () => screen.getByTestId("board");
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) => {
  const target = await button(name);
  await act(async () => {
    fireEvent.click(target);
  });
};
const answer = async (text: string) => {
  fireEvent.change(await screen.findByRole("textbox", { name: /move/i }), {
    target: { value: text },
  });
  await press("Play");
};
const message = () => screen.getByRole("status").textContent;
const outcomes = async (library: GameLibrary, id: string) =>
  (await library.getPractice(id, "black"))?.outcomes;

describe("a practice position", () => {
  it("names the browser tab after the game", async () => {
    const library = createLibrary();
    open(library, await reviewedGame(library, "Bob"));
    await screen.findByText("Position 1 of 2");
    await waitFor(() =>
      expect(document.title).toBe("Practice: Alice vs Bob | Chessed"),
    );
  });

  it("starts before the mistake, from the player's side, without giving it away", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await screen.findByText("Position 1 of 2");
    expect(board().dataset).toMatchObject({
      position: FEN,
      orientation: "black",
    });
    expect(message()).toMatch(/Black to move/);
    expect(message()).toMatch(/blunder/);
    expect(document.body.textContent).not.toContain("g6");
    expect(document.body.textContent).not.toContain("Nc6");
  });

  it("accepts the best move and shows what happened in the game", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const engine = rankingEngine({});
    open(library, id, { engine });
    await answer("Nc6");
    await waitFor(() => expect(message()).toMatch(/Best move/));
    const lines = screen.getByRole("region", { name: "Explore the lines" });
    expect(within(lines).getByRole("button", { name: "2... g6" })).toBeTruthy();
    expect(board().dataset.position).toContain("2n5");
    // The finished review already settles this one. The engine was only asked
    // whether the exercise itself stands up to a closer look.
    expect(
      engine.analyzePosition.mock.calls.map(
        ([request]) => (request as { searchMoves?: string[] }).searchMoves,
      ),
    ).toEqual([[uciLine(FEN, "Nc6")[0], uciLine(FEN, "g6")[0]]]);
    expect(await outcomes(library, id)).toEqual({
      4: { status: "solved", attempts: 1 },
    });
  });

  it("accepts another move that is just as good", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await answer("Qe7");
    await waitFor(() => expect(message()).toMatch(/Just as good/));
  });

  it("asks the engine about a move the review never looked at", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const [best, attempt, game] = [
      uciLine(FEN, "Nc6")[0],
      uciLine(FEN, "Qf6")[0],
      uciLine(FEN, "g6")[0],
    ];
    const engine = rankingEngine({ [best]: -20, [attempt]: -12, [game]: 650 });
    open(library, id, { engine });
    await answer("Qf6");
    await waitFor(() => expect(message()).toMatch(/Just as good/));
    expect(engine.analyzePosition).toHaveBeenCalledWith(
      expect.objectContaining({
        fen: FEN,
        limit: { kind: "depth", value: 16 },
        searchMoves: [best, attempt, game],
      }),
    );
  });

  it("lets a wrong answer be tried again and remembers the help", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await answer("g6");
    await waitFor(() => expect(message()).toMatch(/That is the game move/));
    expect(await outcomes(library, id)).toBeUndefined();
    await press("Try again");
    expect(board().dataset.position).toBe(FEN);
    await answer("Nc6");
    await waitFor(() => expect(message()).toMatch(/Best move/));
    await waitFor(async () =>
      expect(await outcomes(library, id)).toEqual({
        4: { status: "assisted", attempts: 2 },
      }),
    );
  });

  it("hints at the piece to move, not at the move", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    const hint = await button("Hint");
    act(() => hint.focus());
    await press("Hint");
    expect(message()).toMatch(/knight on b8/);
    expect(message()).not.toMatch(/c6/);
    // There is only one, but the keyboard should not lose its place over it.
    expect(document.activeElement).toBe(hint);
    expect(hint.getAttribute("aria-disabled")).toBe("true");
  });

  it("shows the solution and the refutation when asked", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await press("Show solution");
    expect(message()).toMatch(/Nc6/);
    const lines = screen.getByRole("region", { name: "Explore the lines" });
    expect(
      within(lines).getByRole("button", { name: "3. Qxe5+" }),
    ).toBeTruthy();
    expect(await outcomes(library, id)).toEqual({
      4: { status: "revealed", attempts: 0 },
    });
  });

  it("says when a typed move is not possible, until something changes", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    const entry = await screen.findByRole("textbox", { name: "Your move" });
    await answer("Nc3");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Nc3/);
    expect(entry.getAttribute("aria-describedby")).toBe(alert.id);
    expect(board().dataset.position).toBe(FEN);

    fireEvent.change(entry, { target: { value: "Nc" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(entry.getAttribute("aria-invalid")).toBe("false");

    await press("Play");
    await screen.findByRole("alert");
    // The message is about typing, and this move comes from the board.
    fireEvent.click(await screen.findByRole("gridcell", { name: /^g7/ }));
    fireEvent.click(await screen.findByRole("gridcell", { name: /^g6/ }));
    await waitFor(() => expect(message()).toMatch(/That is the game move/));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("starts every position with an empty entry", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    const entry = () =>
      screen.findByRole<HTMLInputElement>("textbox", { name: "Your move" });
    fireEvent.change(await entry(), { target: { value: "Nc" } });
    await press("Skip");
    await screen.findByText("Position 2 of 2");
    expect((await entry()).value).toBe("");
  });

  it("can be answered on the board with the keyboard alone", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    const square = (name: RegExp) => screen.findByRole("gridcell", { name });
    fireEvent.click(await square(/^b8/));
    fireEvent.click(await square(/^c6.*possible move/));
    await waitFor(() => expect(message()).toMatch(/Best move/));
  });

  it("moves on without waiting for a check that no longer matters", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const pending = Promise.withResolvers<PositionAnalysis>();
    const engine: EngineAnalyzer = {
      analyzePosition: vi.fn(() => pending.promise),
      dispose: vi.fn(),
    };
    open(library, id, { engine });
    await answer("Qf6");
    // Most checks are over in a moment, and a blink of other text is no help.
    expect(message()).toMatch(/to move/);
    await waitFor(() => expect(message()).toMatch(/Checking Qf6/));
    await answer("Qg5");
    expect(message()).toMatch(/Checking Qg5/);
    await press("Show solution");
    await act(async () => pending.reject(new Error("too late")));
    expect(message()).toMatch(/Nc6/);
  });
});

describe("a mistake that a closer look does not confirm", () => {
  const holdsUp = { [uciLine(FEN, "g6")[0]]: -15 };

  it("is taken back before the player spends time on it", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id, { engine: rankingEngine(holdsUp) });
    await waitFor(() => expect(message()).toMatch(/does not count/));
    expect(message()).toMatch(/Nc6 is no real improvement on the game move/);
    // Both moves can be compared, and no answer is put in the player's mouth.
    const lines = screen.getByRole("region", { name: "Explore the lines" });
    expect(within(lines).getAllByRole("listitem")).toHaveLength(2);
    expect(within(lines).queryByText("Your move")).toBeNull();
    expect(board().dataset.position).toBe(FEN);
    await waitFor(async () =>
      expect(await outcomes(library, id)).toEqual({
        4: { status: "disputed", attempts: 0 },
      }),
    );
    await press("Next position");
    expect(board().dataset.position).toBe(SECOND_FEN);
    expect(message()).toMatch(/Black to move/);
  });

  it("still counts for a player who solved it first", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const { analyzePosition } = rankingEngine(holdsUp);
    const looking = Promise.withResolvers<void>();
    open(library, id, {
      engine: {
        analyzePosition: async (request) => {
          await looking.promise;
          return analyzePosition(request);
        },
        dispose: vi.fn(),
      },
    });
    await answer("Nc6");
    await waitFor(() => expect(message()).toMatch(/Best move/));
    await act(async () => looking.resolve());
    expect(message()).toMatch(/Best move/);
    expect(await outcomes(library, id)).toEqual({
      4: { status: "solved", attempts: 1 },
    });
  });
});

describe("while Stockfish is still loading", () => {
  it("says what a slow check is waiting for", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const pending = Promise.withResolvers<PositionAnalysis>();
    let report: (share: number) => void = () => undefined;
    open(library, id, {
      engine: {
        analyzePosition: () => pending.promise,
        dispose: () => undefined,
      },
      onStart: (options) => {
        report = options?.onLoading ?? report;
      },
    });
    await answer("Qf6");
    act(() => report(0.3));
    await waitFor(() => expect(message()).toMatch(/Checking Qf6/));
    expect(message()).toMatch(/still loading/);
    act(() => report(1));
    expect(message()).toMatch(/compares it/);
    expect(message()).not.toMatch(/still loading/);
  });
});

describe("exploring after a position", () => {
  it("steps through a line, branches off, and asks the engine on request", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const engine = rankingEngine({ d2d4: 45 });
    open(library, id, { engine });
    await answer("Nc6");
    await waitFor(() => expect(message()).toMatch(/Best move/));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(board().dataset.position).toContain("2B1P3");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.click(await screen.findByRole("gridcell", { name: /^g1/ }));
    fireEvent.click(
      await screen.findByRole("gridcell", { name: /^f3.*possible move/ }),
    );
    expect(await button("3. Nf3")).toBeTruthy();
    engine.analyzePosition.mockClear();
    await press("Evaluate position");
    await waitFor(() => expect(screen.getByText(/at depth 16/)).toBeTruthy());
    expect(engine.analyzePosition).toHaveBeenCalledTimes(1);
  });
});

describe("a practice session", () => {
  it("ends with a summary and offers what is left", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const engine = rankingEngine({});
    open(library, id, { engine });
    await answer("Nc6");
    await press("Next position");
    expect(screen.getByText("Position 2 of 2")).toBeTruthy();
    expect(board().dataset.position).toBe(SECOND_FEN);
    expect(engine.dispose).not.toHaveBeenCalled();
    await press("Skip");
    expect(
      (await screen.findByRole("heading", { level: 1 })).textContent,
    ).toMatch(/1 of 2/);
    expect(screen.getByText(/first try/i)).toBeTruthy();
    expect(screen.getByText(/skipped/i)).toBeTruthy();
    expect(engine.dispose).toHaveBeenCalledTimes(1);

    await press("Practice the one that is left");
    await screen.findByText("Position 1 of 1");
    expect(board().dataset.position).toBe(SECOND_FEN);
    await answer("Qxe4");
    await press("Finish");
    expect(
      (await screen.findByRole("heading", { level: 1 })).textContent,
    ).toMatch(/1 of 1/);
    expect(await button("Practice all 2 again")).toBeTruthy();
  });

  it("says how each position was solved", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await answer("g6");
    await press("Try again");
    await answer("Nc6");
    await press("Next position");
    await press("Hint");
    await answer("Qxe4");
    await press("Finish");
    await screen.findByRole("heading", { name: "2 of 2 solved" });
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual([
      expect.stringMatching(/Solved on the second try$/),
      expect.stringMatching(/Solved with a hint$/),
    ]);
  });

  it("says at the end when the results are not kept", async () => {
    const { device, faults } = unreliableStorage();
    const library = createLibrary(device);
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await screen.findByText("Position 1 of 2");
    faults.left = Number.POSITIVE_INFINITY;
    await answer("Nc6");
    await press("Next position");
    await press("Skip");
    expect(await screen.findByText(/results could not be saved/)).toBeTruthy();
  });

  it("does not claim to keep the results of a game that was removed", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    open(library, id);
    await screen.findByText("Position 1 of 2");
    await library.removeGame(id);
    await press("Skip");
    await press("Skip");
    expect(await screen.findByText(/results could not be saved/)).toBeTruthy();
  });

  it("starts with what is not solved yet, or with everything again", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const solve = (ply: number) =>
      library.recordPractice({
        gameId: id,
        side: "black",
        outcomes: { [ply]: { status: "solved", attempts: 1 } },
      });
    await solve(4);
    const first = open(library, id);
    await screen.findByText("Position 1 of 1");
    expect(board().dataset.position).toBe(SECOND_FEN);
    first.unmount();
    await solve(10);
    open(library, id);
    await screen.findByText("Position 1 of 2");
  });

  it("includes inaccuracies when the player wants them", async () => {
    updatePreferences({ practiceInaccuracies: true });
    const library = createLibrary();
    const id = await reviewedGame(library, "Alice");
    open(library, id);
    await screen.findByText("Position 1 of 1");
    expect(board().dataset.position).toBe(parsed.positions[8]);
    expect(message()).toMatch(/inaccuracy/);
  });

  it("starts over for the other side", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const view = open(library, id, { side: "black" });
    await answer("Nc6");
    view.unmount();
    open(library, id, { side: "white" });
    expect(await screen.findByText(/no mistakes/)).toBeTruthy();
  });

  it("does not leave an engine behind", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Bob");
    const engine = rankingEngine({});
    const view = open(library, id, { engine });
    await screen.findByText("Position 1 of 2");
    view.unmount();
    expect(engine.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("before a session", () => {
  it("asks which side to practice when nobody knows", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library);
    open(library, id);
    const link = await screen.findByRole("link", { name: /Black/ });
    expect(link.getAttribute("href")).toBe(`/practice/${id}?side=black`);
  });

  it("says so when a player has nothing to practice", async () => {
    const library = createLibrary();
    const id = await reviewedGame(library, "Alice");
    open(library, id);
    expect(await screen.findByText(/no mistakes/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Black/ }).getAttribute("href"),
    ).toBe(`/practice/${id}?side=black`);
  });

  it("analyzes an unreviewed game first, then starts", async () => {
    const library = createLibrary();
    const { game } = await library.importGame({
      source: "manual-pgn",
      pgn: PGN,
      createdAt: "2026-10-04T12:00:00.000Z",
    });
    open(library, game.id, {
      side: "black",
      reviewRunner: vi.fn(async () => review),
    });
    await press("Analyze Game");
    expect(await screen.findByText("Position 1 of 2")).toBeTruthy();
  });

  it("leads the keyboard through an analysis to the question after it", async () => {
    const library = createLibrary();
    const { game } = await library.importGame({
      source: "manual-pgn",
      pgn: PGN,
      createdAt: "2026-10-04T12:00:00.000Z",
    });
    const run = Promise.withResolvers<typeof review>();
    open(library, game.id, { reviewRunner: () => run.promise });
    const start = await button("Analyze Game");
    act(() => start.focus());
    await press("Analyze Game");
    expect(document.activeElement).toBe(screen.getByRole("status"));
    const cancel = await button("Cancel analysis");
    act(() => cancel.focus());
    await act(async () => run.resolve(review));
    expect(document.activeElement).toBe(
      await screen.findByRole("heading", { name: /^Whose mistakes/ }),
    );
  });

  it("explains a game that is not there", async () => {
    open(createLibrary(), "missing", { side: "white" });
    expect(
      within(await screen.findByRole("alert")).getByRole("heading", {
        name: "Game not found",
      }),
    ).toBeTruthy();
  });
});
