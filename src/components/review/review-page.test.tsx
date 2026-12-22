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
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { EngineInitializationError } from "@/lib/analysis/errors";
import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import { GameLibrary } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import {
  buildWholeGameReview,
  type WholeGameReview,
} from "@/lib/review/game-review";
import { renderReviewReport } from "@/lib/review/markdown-report";
import type {
  EngineAnalyzer,
  EngineEvaluation,
  EngineFactory,
} from "@/lib/review/interfaces";
import type { ReviewSessionPayload } from "@/lib/review/session-store";
import { brokenStorage } from "@/test-support/broken-storage";

import { ReviewPage } from "./review-page";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    onError,
  }: {
    src: string;
    alt: string;
    onError?: () => void;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} onError={onError} />
  ),
}));
vi.mock("react-chessboard", () => ({
  Chessboard: ({
    options,
  }: {
    options: { position: string; boardOrientation: "white" | "black" };
  }) => (
    <div
      data-testid="board"
      data-position={options.position}
      data-orientation={options.boardOrientation}
    />
  ),
}));

/** Each test gets its own, so no review survives into the next one. */
let library: GameLibrary;
beforeEach(() => {
  library = new GameLibrary({ device: null });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  // Makes the preferences module read the now empty storage again.
  window.dispatchEvent(new StorageEvent("storage"));
});

const pgn = "1. e4 e5 2. Nf3 Nc6 3. Bb5";
const game = parsePgnToReviewGame(pgn);
const session: ReviewSessionPayload = {
  source: "manual-pgn",
  pgn,
  createdAt: "2026-09-15T12:00:00.000Z",
  summary: { id: "game", white: "Alice", black: "Bob" },
};
const cp = (value: number): EngineEvaluation => ({
  kind: "centipawns",
  perspective: "white",
  value,
});

function fakeReview(
  accuracy: WholeGameReview["accuracy"] = {
    white: { value: null, scoredMoveCount: 0, unavailableMoveCount: 3 },
    black: { value: null, scoredMoveCount: 0, unavailableMoveCount: 2 },
    methodology: {
      version: "chessed-accuracy-v1",
      outcomeExpectationScaleCentipawns: 410,
      perMoveTransform: "one-minus-drop-to-fourth-power",
      aggregation: "uniform-arithmetic-mean",
    },
  },
): WholeGameReview {
  const classes = ["best", "good", "inaccuracy", "mistake", "blunder"] as const;
  return {
    metadata: {
      players: { white: { color: "white" }, black: { color: "black" } },
      startingFen: game.startingFen,
      customStartingPosition: false,
      moveCount: 5,
    },
    // Deliberately distinct from moves[0].evaluationBefore so a test can tell
    // retained position-0 evidence apart from move-level evidence.
    startingPosition: {
      status: "analyzed",
      positionIndex: 0,
      followingMovePly: 1,
      analysis: {
        fen: game.startingFen,
        evaluation: cp(20),
        bestMoveUci: "e2e4",
        principalVariationUci: ["e2e4"],
        limit: { requested: { kind: "depth", value: 12 }, achievedDepth: 12 },
        engine: { name: "Stockfish" },
      },
    },
    moves: game.moves.map((move, index) => ({
      ply: move.ply,
      moveNumber: Math.floor(index / 2) + 1,
      player: index % 2 === 0 ? "white" : "black",
      san: move.san,
      uci: move.uci,
      fenBefore: game.positions[index],
      fenAfter: game.positions[index + 1],
      bestMoveUci: index === 0 ? "e2e4" : null,
      principalVariationUci: index === 0 ? ["e2e4", "e7e5"] : [],
      evaluationBefore:
        index === 1
          ? cp(-142)
          : index === 4
            ? { kind: "mate", perspective: "white", moves: 3 }
            : cp(index * 10),
      evaluationAfter: cp(index * 10 - 5),
      playerEvaluationBefore: null,
      playerOutcomeAfter: null,
      centipawnLoss: index * 10,
      mateTransition: null,
      terminalOutcome: null,
      playedBestMove: index === 0,
      classification: {
        status: "classified",
        classification: classes[index],
        evidence: {} as never,
      },
      specialClassification: null,
      observation: {} as never,
      analysisBefore: null,
      analysisAfter: null,
    })),
    counts: {
      best: 1,
      good: 1,
      inaccuracy: 1,
      mistake: 1,
      blunder: 1,
      unavailable: 0,
    },
    specialCounts: { great: 0, brilliant: 0, miss: 0 },
    accuracy,
    provenance: {
      methodologyVersion: "chessed-review-v3",
      engines: [],
      requestedLimits: [],
      achievedDepthRange: null,
      analyzedPositionCount: 6,
      terminalPositionCount: 0,
      unavailablePositionCount: 0,
    },
  };
}

function analyzer() {
  return {
    analyzePosition: vi.fn(),
    dispose: vi.fn(),
  } satisfies EngineAnalyzer;
}

function renderPage(
  options: {
    reviewRunner?: typeof import("@/lib/analysis/review-game").reviewGame;
    analyzerFactory?: EngineFactory;
    profileLoader?: (
      username: string,
    ) => Promise<import("@/lib/sources/chesscom/types").ChessComPlayerProfile>;
    soundPlayer?: (sound: import("@/lib/chess/move-sound").MoveSound) => void;
    session?: ReviewSessionPayload;
    initialPly?: number;
    clipboardWriter?: (text: string) => Promise<void>;
    reportDownloader?: (file: import("./review-page").ReportFile) => void;
  } = {},
) {
  return render(
    <ReviewPage
      sessionId="session"
      library={library}
      sessionReader={() => options.session ?? session}
      initialPly={options.initialPly}
      analyzerFactory={options.analyzerFactory ?? analyzer}
      reviewRunner={options.reviewRunner}
      profileLoader={options.profileLoader}
      soundPlayer={options.soundPlayer ?? vi.fn()}
      clipboardWriter={options.clipboardWriter}
      reportDownloader={options.reportDownloader}
    />,
  );
}

async function loaded() {
  await screen.findByRole("button", { name: "Analyze Game" });
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}

describe("review-page analysis workflow", () => {
  it("names the browser tab after the game while it is open", async () => {
    document.title = "Review | Chessed";
    const { unmount } = renderPage();
    await loaded();
    await waitFor(() => expect(document.title).toBe("Alice vs Bob | Chessed"));
    unmount();
    expect(document.title).toBe("Review | Chessed");

    const next = renderPage();
    await waitFor(() => expect(document.title).toBe("Alice vs Bob | Chessed"));
    // The next page brings its own title before this one is gone.
    document.title = "Library | Chessed";
    next.unmount();
    expect(document.title).toBe("Library | Chessed");
  });

  const distinctAccuracy: WholeGameReview["accuracy"] = {
    white: { value: 91.2, scoredMoveCount: 3, unavailableMoveCount: 0 },
    black: { value: 73.4, scoredMoveCount: 1, unavailableMoveCount: 1 },
    methodology: {
      version: "chessed-accuracy-v1",
      outcomeExpectationScaleCentipawns: 410,
      perMoveTransform: "one-minus-drop-to-fourth-power",
      aggregation: "uniform-arithmetic-mean",
    },
  };

  it("shows truthful pre-analysis, pending, completed, and partial-coverage states", async () => {
    const pending = Promise.withResolvers<WholeGameReview>();
    renderPage({ reviewRunner: () => pending.promise });
    await loaded();
    expect(screen.getAllByText("—")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(await screen.findAllByText("Analyzing…")).toHaveLength(2);
    await act(async () => pending.resolve(fakeReview(distinctAccuracy)));
    expect(await screen.findByText("91.2%")).toBeTruthy();
    expect(screen.getByText("73.4%")).toBeTruthy();
    expect(screen.getByText("1 scored · 1 unavailable")).toBeTruthy();
    expect(screen.queryByText("3 scored")).toBeNull();
  });

  it("puts into words what stands beside each player", async () => {
    renderPage({
      reviewRunner: vi.fn().mockResolvedValue(fakeReview(distinctAccuracy)),
    });
    await loaded();
    const player = (name: string) =>
      within(screen.getByRole("group", { name }));
    expect(
      player("Bottom player").getByText(
        "White player Chessed Accuracy not analyzed",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(
      await player("Bottom player").findByText(
        "White player Chessed Accuracy 91.2%. 3 scored",
      ),
    ).toBeTruthy();
    expect(
      player("Top player").getByText(
        "Black player Chessed Accuracy 73.4%. 1 scored · 1 unavailable",
      ),
    ).toBeTruthy();
  });

  it.each([
    ["white", "black", "73.4%", "white", "91.2%"],
    ["black", "white", "91.2%", "black", "73.4%"],
  ] as const)(
    "keeps color-owned accuracy with player rows in %s orientation",
    async (orientation, topColor, topScore, bottomColor, bottomScore) => {
      renderPage({
        session:
          orientation === "black"
            ? {
                ...session,
                source: "chesscom",
                summary: {
                  id: "game",
                  requestedUsername: "Bob",
                  white: "Alice",
                  black: "Bob",
                },
              }
            : session,
        reviewRunner: vi.fn().mockResolvedValue(fakeReview(distinctAccuracy)),
      });
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
      await screen.findByText("91.2%");
      const top = document.querySelector('[data-board-side="top"]')!;
      const bottom = document.querySelector('[data-board-side="bottom"]')!;
      expect(top.getAttribute("data-player-color")).toBe(topColor);
      expect(top.textContent).toContain(topScore);
      expect(bottom.getAttribute("data-player-color")).toBe(bottomColor);
      expect(bottom.textContent).toContain(bottomScore);
    },
  );

  it("moves unchanged color-owned values on manual flip and keeps them across navigation", async () => {
    renderPage({
      reviewRunner: vi.fn().mockResolvedValue(fakeReview(distinctAccuracy)),
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByText("91.2%");
    fireEvent.click(screen.getByRole("button", { name: /Flip board/ }));
    expect(
      document.querySelector('[data-board-side="top"]')?.textContent,
    ).toContain("91.2%");
    expect(
      document.querySelector('[data-board-side="bottom"]')?.textContent,
    ).toContain("73.4%");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("91.2%")).toBeTruthy();
    expect(screen.getByText("73.4%")).toBeTruthy();
  });

  it.each([
    ["WhiteUser", "white", "WhiteUser", "BlackUser"],
    ["bLaCkUsEr", "black", "BlackUser", "WhiteUser"],
  ] as const)(
    "orients an imported review for %s and places the matching card at the bottom",
    async (requestedUsername, orientation, bottomName, topName) => {
      renderPage({
        session: {
          ...session,
          source: "chesscom",
          summary: {
            id: "game",
            requestedUsername,
            white: "WhiteUser",
            black: "BlackUser",
          },
        },
      });
      await loaded();
      expect(screen.getByTestId("board").dataset.orientation).toBe(orientation);
      expect(
        document.querySelector('[data-board-side="bottom"]')?.textContent,
      ).toContain(bottomName);
      expect(
        document.querySelector('[data-board-side="top"]')?.textContent,
      ).toContain(topName);
      expect(
        document
          .querySelector('[data-player-role="reviewed"]')
          ?.getAttribute("data-board-side"),
      ).toBe("bottom");
    },
  );

  it("defaults manual PGN to White and flips board and cards without changing ply or move order", async () => {
    renderPage();
    await loaded();
    const board = screen.getByTestId("board");
    expect(board.dataset.orientation).toBe("white");
    expect(
      document.querySelector('[data-board-side="bottom"]')?.textContent,
    ).toContain("Alice");
    fireEvent.click(screen.getByRole("button", { name: "White move Nf3" }));
    fireEvent.click(screen.getByRole("button", { name: /Flip board/ }));
    expect(board.dataset.orientation).toBe("black");
    expect(board.dataset.position).toBe(game.positions[3]);
    expect(
      document.querySelector('[data-board-side="bottom"]')?.textContent,
    ).toContain("Bob");
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual(["Move", "White", "Black"]);
  });

  it("resets a manual flip to each newly selected game's reviewed-player perspective", async () => {
    const sessions: Record<string, ReviewSessionPayload> = {
      black: {
        ...session,
        source: "chesscom",
        summary: {
          id: "black-game",
          requestedUsername: "Bob",
          white: "Alice",
          black: "Bob",
        },
      },
      white: {
        ...session,
        source: "chesscom",
        summary: {
          id: "white-game",
          requestedUsername: "Alice",
          white: "Alice",
          black: "Bob",
        },
      },
    };
    const view = render(
      <ReviewPage
        sessionId="black"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        soundPlayer={vi.fn()}
      />,
    );
    await loaded();
    expect(screen.getByTestId("board").dataset.orientation).toBe("black");
    fireEvent.click(screen.getByRole("button", { name: /Flip board/ }));
    expect(screen.getByTestId("board").dataset.orientation).toBe("white");
    view.rerender(
      <ReviewPage
        sessionId="white"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        soundPlayer={vi.fn()}
      />,
    );
    await loaded();
    expect(screen.getByTestId("board").dataset.orientation).toBe("white");
    expect(
      document.querySelector('[data-board-side="bottom"]')?.textContent,
    ).toContain("Alice");
  });

  it("loads correctly associated profiles only for trustworthy Chess.com sessions", async () => {
    const chessComSession: ReviewSessionPayload = {
      ...session,
      source: "chesscom",
      summary: {
        id: "game",
        white: "WhiteUser",
        black: "BlackUser",
        whiteRating: 1800,
        blackRating: 1700,
      },
    };
    const loader = vi.fn(async (username: string) => ({
      username,
      avatarUrl: `https://images.chesscomfiles.com/uploads/v1/user/${username}.png`,
      profileUrl: `https://www.chess.com/member/${username}`,
    }));
    renderPage({ session: chessComSession, profileLoader: loader });
    await loaded();
    await waitFor(() =>
      expect(document.querySelectorAll("img")).toHaveLength(2),
    );
    expect(loader.mock.calls.map(([name]) => name)).toEqual([
      "WhiteUser",
      "BlackUser",
    ]);
    const white = document.querySelector('[data-player-color="white"]')!;
    const black = document.querySelector('[data-player-color="black"]')!;
    expect(white.textContent).toContain("WhiteUser");
    expect(white.querySelector("img")?.getAttribute("src")).toContain(
      "WhiteUser",
    );
    expect(black.textContent).toContain("BlackUser");
    expect(black.querySelector("img")?.getAttribute("src")).toContain(
      "BlackUser",
    );
    fireEvent.error(white.querySelector("img")!);
    expect(white.querySelector("img")).toBeNull();
    expect(white.textContent).toContain("W");
  });

  it("starts a name with a whole character, whatever it is", async () => {
    const pgn = '[White " 🦊fox"]\n[Black "émile"]\n\n1. e4';
    renderPage({ session: { ...session, pgn, summary: undefined } });
    await loaded();
    const initial = (color: string) =>
      document.querySelector(`[data-player-color="${color}"] [data-color]`)
        ?.textContent;
    expect(initial("white")).toBe("🦊");
    expect(initial("black")).toBe("É");
  });

  it("never queries manual PGN names and renders neutral avatar fallbacks", async () => {
    const loader = vi.fn();
    renderPage({ profileLoader: loader });
    await loaded();
    expect(loader).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-player-color="white"]')?.textContent,
    ).toContain("Alice");
    expect(document.querySelectorAll("[data-player-color] img")).toHaveLength(
      0,
    );
  });

  it("keeps fallbacks usable when profile lookup fails or has no avatar", async () => {
    const chessComSession: ReviewSessionPayload = {
      ...session,
      source: "chesscom",
    };
    const loader = vi.fn(async (username: string) => {
      if (username === "Alice") throw new Error("offline");
      return { username, avatarUrl: null, profileUrl: null };
    });
    renderPage({ session: chessComSession, profileLoader: loader });
    await loaded();
    await act(async () => Promise.resolve());
    expect(document.querySelectorAll("[data-player-color] img")).toHaveLength(
      0,
    );
    expect(screen.getAllByText("A")).toHaveLength(1);
    expect(screen.getAllByText("B")).toHaveLength(1);
  });

  it("plays at most one destination sound per deliberate navigation and none at start", async () => {
    const player = vi.fn();
    renderPage({ soundPlayer: player });
    await loaded();
    expect(player).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "White move Bb5" }));
    expect(player).toHaveBeenCalledTimes(1);
    expect(player).toHaveBeenLastCalledWith("move");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(player).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByText(/Starting position/)).toBeTruthy();
    expect(player).toHaveBeenCalledTimes(5);
  });

  it("mutes immediately, persists the preference, and does not replay on rerender", async () => {
    const player = vi.fn();
    renderPage({ soundPlayer: player });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Mute move sounds" }));
    fireEvent.click(screen.getByRole("button", { name: "White move e4" }));
    expect(player).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("chessed.sound.enabled.v1")).toBe(
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "Unmute move sounds" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(player).toHaveBeenCalledTimes(1);
  });

  it("explains a missing browser session", async () => {
    render(
      <ReviewPage
        sessionId="missing"
        library={new GameLibrary({ device: createMemoryStorage() })}
        sessionReader={() => undefined}
      />,
    );
    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByRole("heading", { level: 1 }).textContent).toBe(
      "Game not found",
    );
    expect(alert.getByText(/opened in another browser/)).toBeTruthy();
  });

  it("does not call a game missing when saved games cannot be reached", async () => {
    render(
      <ReviewPage
        sessionId="unknown"
        library={new GameLibrary({ device: brokenStorage() })}
        sessionReader={() => undefined}
      />,
    );
    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByRole("heading", { level: 1 }).textContent).toMatch(
      /cannot be reached/,
    );
    expect(screen.queryByText(/not found/i)).toBeNull();
  });

  it("does not start analysis automatically and keeps initial navigation usable", async () => {
    const runner = vi.fn();
    renderPage({ reviewRunner: runner });
    await loaded();
    expect(runner).not.toHaveBeenCalled();
    expect(screen.getByText(/Engine review has not been run/)).toBeTruthy();
    expect(screen.getByText(/Starting position/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText(/Ply 1/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText(/Starting position/)).toBeTruthy();
  });

  it("keeps White and Black cells mapped to their own ply during click and keyboard navigation", async () => {
    renderPage();
    await loaded();
    expect(screen.queryByRole("button", { current: "step" })).toBeNull();

    const white = screen.getByRole("button", { name: "White move e4" });
    const black = screen.getByRole("button", { name: "Black move e5" });
    expect(white.closest('[role="row"]')).toBe(black.closest('[role="row"]'));

    fireEvent.click(white);
    expect(white.getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("board").getAttribute("data-position")).toBe(
      game.positions[1],
    );

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(black.getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("board").getAttribute("data-position")).toBe(
      game.positions[2],
    );

    fireEvent.keyDown(window, { key: "ArrowRight" });
    const nextWhite = screen.getByRole("button", { name: "White move Nf3" });
    expect(nextWhite.getAttribute("aria-current")).toBe("step");
    expect(nextWhite.closest('[role="row"]')).not.toBe(
      black.closest('[role="row"]'),
    );
  });

  it("scrolls the list, and nothing around it, to keep the selected move in sight", async () => {
    renderPage();
    await loaded();
    const grid = screen.getByRole("grid", { name: "Move history" });
    const place = (element: Element, top: number, bottom: number) => {
      element.getBoundingClientRect = () =>
        ({ top, bottom, height: bottom - top }) as DOMRect;
    };
    place(grid, 100, 300);
    place(grid.firstElementChild!, 100, 130);
    const scrollBy = vi.fn();
    grid.scrollBy = scrollBy;
    const visit = (name: string, top: number) => {
      const move = screen.getByRole("button", { name });
      place(move, top, top + 40);
      fireEvent.click(move);
    };

    visit("White move e4", 130);
    expect(scrollBy).not.toHaveBeenCalled();
    visit("White move Bb5", 320);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 60, behavior: "smooth" });

    // Whatever lies under the column names is out of sight as well.
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    visit("White move Nf3", 110);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -20, behavior: "auto" });
    expect(scrollBy).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("starts exactly once, reports real progress, and prevents a duplicate start", async () => {
    let resolve!: (review: WholeGameReview) => void;
    const pending = new Promise<WholeGameReview>((value) => {
      resolve = value;
    });
    const runner = vi.fn(async ({ onProgress }) => {
      onProgress?.({
        phase: "analysis",
        completedPositions: 2,
        totalPositions: 6,
      });
      return pending;
    });
    const factory = vi.fn(analyzer);
    renderPage({ reviewRunner: runner, analyzerFactory: factory });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(await screen.findByText("Analyzing 2 / 6 steps")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Analyze Game" })).toBeNull();
    expect(runner).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(1);
    await act(async () => resolve(fakeReview()));
  });

  it("says how far Stockfish has loaded once that takes a while", async () => {
    let report: (share: number) => void = () => undefined;
    const pending = Promise.withResolvers<WholeGameReview>();
    renderPage({
      reviewRunner: () => pending.promise,
      analyzerFactory: (options) => {
        report = options?.onLoading ?? report;
        return analyzer();
      },
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    const says = async (share: number, text: string) => {
      act(() => report(share));
      expect(await screen.findByText(text)).toBeTruthy();
    };
    act(() => report(0.12));
    // Usually this is over in a blink, and a flash of other text is no help.
    expect(screen.getByText("Analyzing 0 / 6 steps")).toBeTruthy();
    await says(0.4299, "Loading Stockfish, 42%");
    expect(
      screen.getByRole("progressbar", { name: "Loading Stockfish" }),
    ).toMatchObject({ value: 42, max: 100 });
    expect(screen.getByText(/^Stockfish is loading/)).toBeTruthy();
    await says(1, "Analyzing 0 / 6 steps");
    expect(screen.getByText(/^Stockfish is analyzing/)).toBeTruthy();
    await act(async () => pending.resolve(fakeReview()));
    act(() => report(0.5));
    expect(screen.queryByText(/Loading Stockfish/)).toBeNull();
  });

  it("blames the connection when Stockfish cannot be loaded", async () => {
    const failure = new EngineInitializationError();
    const runner = vi.fn().mockRejectedValue(failure);
    renderPage({ reviewRunner: runner });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Stockfish could not be loaded. Check your connection, then try again.",
    );
    expect(screen.getByRole("button", { name: "Analyze Again" })).toBeTruthy();
  });

  it("cancels without partial results, disposes, and permits retry", async () => {
    const analyzers = [analyzer(), analyzer()];
    const runner = vi.fn(
      ({ signal, onProgress }) =>
        new Promise<WholeGameReview>((resolve, reject) => {
          onProgress?.({
            phase: "analysis",
            completedPositions: 1,
            totalPositions: 6,
          });
          signal?.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
          void resolve;
        }),
    );
    renderPage({
      reviewRunner: runner,
      analyzerFactory: () => analyzers.shift()!,
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel analysis" }),
    );
    expect(await screen.findByText(/No partial review was kept/)).toBeTruthy();
    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    expect(screen.queryByText("Best")).toBeNull();
    expect(analyzers).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Analyze Again" }));
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it("keeps the keyboard focus where the analysis is reported", async () => {
    const runs: PromiseWithResolvers<WholeGameReview>[] = [];
    renderPage({
      reviewRunner: () => {
        const run = Promise.withResolvers<WholeGameReview>();
        runs.push(run);
        return run.promise;
      },
    });
    await loaded();
    const use = (name: string) => {
      const control = screen.getByRole("button", { name });
      act(() => control.focus());
      fireEvent.click(control);
      return control;
    };
    const message = () =>
      screen
        .getAllByRole("status")
        .find((element) => element.dataset.state !== undefined);

    use("Analyze Game");
    expect(document.activeElement).toBe(message());
    expect(message()?.textContent).toMatch(/Stockfish is analyzing/);
    use("Cancel analysis");
    expect(document.activeElement).toBe(message());
    use("Analyze Again");
    act(() => screen.getByRole("button", { name: "Cancel analysis" }).focus());
    await act(async () => runs[1].resolve(fakeReview()));
    expect(document.activeElement).toBe(message());

    // This one is in the summary, which goes away with the review.
    use("Analyze Again");
    expect(document.activeElement).toBe(message());
    act(() => screen.getByRole("button", { name: "Cancel analysis" }).focus());
    await act(async () => runs[2].reject(new Error("No engine today.")));
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("resets progress on a repeated run and ignores stale completion", async () => {
    const first = Promise.withResolvers<WholeGameReview>();
    const second = Promise.withResolvers<WholeGameReview>();
    const runner = vi
      .fn()
      .mockImplementationOnce(async ({ onProgress }) => {
        onProgress?.({
          phase: "confirmation",
          completedPositions: 8,
          totalPositions: 9,
        });
        return first.promise;
      })
      .mockImplementationOnce(() => second.promise);
    renderPage({ reviewRunner: runner });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(await screen.findByText("Analyzing 8 / 9 steps")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel analysis" }));
    fireEvent.click(screen.getByRole("button", { name: "Analyze Again" }));
    expect(await screen.findByText("Analyzing 0 / 6 steps")).toBeTruthy();

    await act(async () => first.resolve(fakeReview()));
    expect(screen.getByText("Analyzing 0 / 6 steps")).toBeTruthy();
    await act(async () => second.resolve(fakeReview()));
    expect(await screen.findByText("Engine evaluation:")).toBeTruthy();
  });

  it("shows a safe failure and retries", async () => {
    const runner = vi
      .fn()
      .mockRejectedValueOnce(new Error("secret stack details"))
      .mockResolvedValueOnce(fakeReview());
    renderPage({ reviewRunner: runner });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The game could not be analyzed",
    );
    expect(screen.queryByText(/secret stack/)).toBeNull();
    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Analyze Again" }));
    await screen.findByText("Engine evaluation:");
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it("clears a completed score immediately when the session changes", async () => {
    const sessions: Record<string, ReviewSessionPayload> = {
      first: session,
      second: {
        ...session,
        pgn: "1. d4 d5",
        summary: { id: "two", white: "Carol", black: "Dan" },
      },
    };
    const runner = vi.fn().mockResolvedValue(fakeReview(distinctAccuracy));
    const view = render(
      <ReviewPage
        sessionId="first"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        reviewRunner={runner}
        soundPlayer={vi.fn()}
      />,
    );
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByText("91.2%");
    view.rerender(
      <ReviewPage
        sessionId="second"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        reviewRunner={runner}
        soundPlayer={vi.fn()}
      />,
    );
    expect(screen.queryByText("91.2%")).toBeNull();
    await screen.findAllByText("Carol");
    expect(screen.getAllByText("—")).toHaveLength(2);
  });

  it("rejects completed review data that does not match the loaded game", async () => {
    const invalidReview = fakeReview();
    invalidReview.metadata.moveCount = 4;
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(invalidReview) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not be analyzed",
    );
    expect(screen.queryByText("Best")).toBeNull();
  });

  it("maps initial, White, Black, final, and every ordinary classification without sign flipping", async () => {
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(fakeReview()) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByText("Engine evaluation:");
    expect(screen.getByText("0.00")).toBeTruthy();
    for (const label of ["Best", "Good", "Inaccuracy", "Mistake", "Blunder"])
      expect(screen.getByText(label)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Black move e5/ }));
    // Scoped to the heading: the graph readout names the same position too.
    expect(screen.getByRole("heading", { name: "1... e5" })).toBeTruthy();
    expect(screen.getByText("-1.42")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /White move Bb5/ }));
    expect(screen.getByRole("heading", { name: "3. Bb5" })).toBeTruthy();
    expect(screen.getByText("M3")).toBeTruthy();
  });

  it("shows composed special labels while retaining ordinary review data", async () => {
    const review = fakeReview();
    (["great", "brilliant", "miss"] as const).forEach((value, index) => {
      review.moves[index].specialClassification = {
        classification: value,
        evidence: {} as never,
      };
    });
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(review) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    for (const label of ["Great", "Brilliant", "Miss"]) {
      expect(await screen.findByText(label)).toBeTruthy();
    }
    expect(review.moves[0].classification).toMatchObject({
      classification: "best",
    });
  });

  it("shows unavailable evidence and terminal checkmate/draw semantics", async () => {
    const review = fakeReview();
    review.moves[0].classification = {
      status: "unavailable",
      reason: "missing-after-analysis",
    };
    review.moves[3].evaluationAfter = null;
    review.moves[3].terminalOutcome = {
      kind: "terminal",
      reason: "checkmate",
      result: "win",
    };
    review.moves[4].evaluationAfter = null;
    review.moves[4].terminalOutcome = {
      kind: "terminal",
      reason: "stalemate",
      result: "draw",
    };
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(review) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByText("Engine evaluation:");
    fireEvent.click(screen.getByRole("button", { name: /White move e4/ }));
    expect(screen.getAllByText("e4")).toHaveLength(2);
    expect(screen.getByText("1. e4 e5")).toBeTruthy();
    expect(screen.queryByText("e2e4")).toBeNull();
    expect(screen.getByText(/required to classify/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Black move Nc6/ }));
    expect(screen.getByText(/Checkmate \(win\)/)).toBeTruthy();
    expect(screen.getByText("Terminal position")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /White move Bb5/ }));
    expect(screen.getByText(/Stalemate \(draw\)/)).toBeTruthy();
  });

  it("disposes a running analyzer on unmount and ignores late completion", async () => {
    const instance = analyzer();
    let resolve!: (review: WholeGameReview) => void;
    const runner = vi.fn(
      () =>
        new Promise<WholeGameReview>((value) => {
          resolve = value;
        }),
    );
    const view = renderPage({
      reviewRunner: runner,
      analyzerFactory: () => instance,
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    view.unmount();
    expect(instance.dispose).toHaveBeenCalledTimes(1);
    await act(async () => resolve(fakeReview()));
  });
});

describe("review-page evaluation graph", () => {
  const GRAPH_WIDTH = 600;

  /** jsdom has no layout, so the plot is given a deterministic width. */
  function graph(): HTMLElement {
    const element = screen.getByRole("slider", { name: /evaluation graph/i });
    element.getBoundingClientRect = () =>
      ({ left: 0, width: GRAPH_WIDTH }) as DOMRect;
    return element;
  }

  function clickPosition(positionIndex: number, lastIndex: number) {
    fireEvent.click(graph(), {
      clientX: (positionIndex / lastIndex) * GRAPH_WIDTH,
    });
  }

  async function analyzed(
    options: Parameters<typeof renderPage>[0] = {},
  ): Promise<void> {
    renderPage({
      reviewRunner: vi.fn().mockResolvedValue(fakeReview()),
      ...options,
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
  }

  it("shows no graph before a review completes", async () => {
    const pending = Promise.withResolvers<WholeGameReview>();
    renderPage({ reviewRunner: () => pending.promise });
    await loaded();
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(screen.queryByRole("slider")).toBeNull();
    await act(async () => pending.resolve(fakeReview()));
    expect(
      screen.getByRole("slider", { name: /evaluation graph/i }),
    ).toBeTruthy();
  });

  it("plots one position per canonical index starting at the starting position", async () => {
    await analyzed();
    const plot = graph();
    expect(plot.getAttribute("aria-valuemin")).toBe("0");
    expect(plot.getAttribute("aria-valuemax")).toBe("5");
    expect(plot.getAttribute("aria-valuenow")).toBe("0");
    expect(plot.getAttribute("aria-valuetext")).toBe(
      "Starting position, +0.20",
    );
  });

  it("navigates the board, move list, and review from a graph selection", async () => {
    await analyzed();
    clickPosition(3, 5);
    expect(graph().getAttribute("aria-valuenow")).toBe("3");
    expect(screen.getByTestId("board").getAttribute("data-position")).toBe(
      game.positions[3],
    );
    expect(screen.getByText("Ply 3 / 5")).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /White move Nf3/ })
        .getAttribute("aria-current"),
    ).toBe("step");
    expect(screen.getByRole("heading", { name: "2. Nf3" })).toBeTruthy();
  });

  it("reflects a move-list selection back into the graph", async () => {
    await analyzed();
    fireEvent.click(screen.getByRole("button", { name: /Black move Nc6/ }));
    const plot = graph();
    expect(plot.getAttribute("aria-valuenow")).toBe("4");
    expect(plot.getAttribute("aria-valuetext")).toBe("2... Nc6, +0.25");
    expect(plot.getAttribute("data-selected-position")).toBe("4");
  });

  it("follows keyboard arrow navigation without double-stepping", async () => {
    await analyzed();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(graph().getAttribute("aria-valuenow")).toBe("1");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(graph().getAttribute("aria-valuenow")).toBe("2");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(graph().getAttribute("aria-valuenow")).toBe("1");
  });

  it("answers to every key a slider should, and to no combination", async () => {
    await analyzed();
    const after = (key: string, modifiers = {}) => {
      fireEvent.keyDown(graph(), { key, ...modifiers });
      return graph().getAttribute("aria-valuenow");
    };
    expect(after("End")).toBe("5");
    expect(after("ArrowUp")).toBe("5");
    expect(after("ArrowDown")).toBe("4");
    expect(after("ArrowLeft")).toBe("3");
    expect(after("ArrowUp")).toBe("4");
    // Ten moves at a time, but never off the graph.
    expect(after("PageDown")).toBe("0");
    expect(after("PageUp")).toBe("5");
    expect(after("Home", { ctrlKey: true })).toBe("5");
    expect(after("Home")).toBe("0");
  });

  it("reports the semantic value rather than a bounded plot value", async () => {
    await analyzed();
    // Ply 5 retains a mate evaluation in the fixture's final position.
    const review = fakeReview();
    expect(review.moves[4].evaluationBefore).toMatchObject({ kind: "mate" });
    clickPosition(1, 5);
    expect(
      document.querySelector("[data-graph-readout-value]")?.textContent,
    ).toBe("-0.05");
  });

  it("plays exactly one destination sound and stays silent at position 0", async () => {
    const soundPlayer = vi.fn();
    await analyzed({ soundPlayer });
    clickPosition(2, 5);
    expect(soundPlayer).toHaveBeenCalledTimes(1);
    clickPosition(2, 5);
    expect(soundPlayer).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(graph(), { key: "Home" });
    expect(soundPlayer).toHaveBeenCalledTimes(1);
    expect(graph().getAttribute("aria-valuenow")).toBe("0");
  });

  it("is unchanged in value and order when the board is flipped", async () => {
    await analyzed();
    clickPosition(2, 5);
    const before = graph().getAttribute("aria-valuetext");
    fireEvent.click(screen.getByRole("button", { name: /Flip board/ }));
    expect(screen.getByTestId("board").getAttribute("data-orientation")).toBe(
      "black",
    );
    expect(graph().getAttribute("aria-valuetext")).toBe(before);
    expect(graph().getAttribute("aria-valuenow")).toBe("2");
  });

  it.each(["cancelled", "failed"] as const)(
    "keeps no stale graph after an incomplete %s review",
    async (outcome) => {
      const pending = Promise.withResolvers<WholeGameReview>();
      const runner = vi
        .fn()
        .mockResolvedValueOnce(fakeReview())
        .mockImplementationOnce(() => pending.promise);
      renderPage({ reviewRunner: runner });
      await loaded();
      fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
      await screen.findByRole("slider", { name: /evaluation graph/i });

      fireEvent.click(screen.getByRole("button", { name: "Analyze Again" }));
      expect(screen.queryByRole("slider")).toBeNull();
      if (outcome === "cancelled") {
        fireEvent.click(
          screen.getByRole("button", { name: "Cancel analysis" }),
        );
        await act(async () => pending.resolve(fakeReview()));
        expect(
          await screen.findByText(/No partial review was kept/),
        ).toBeTruthy();
      } else {
        await act(async () => {
          pending.reject(new Error("engine gone"));
          await pending.promise.catch(() => undefined);
        });
        expect(await screen.findByRole("alert")).toBeTruthy();
      }
      expect(screen.queryByRole("slider")).toBeNull();
    },
  );

  it("clears the previous game's graph immediately on a session change", async () => {
    const sessions: Record<string, ReviewSessionPayload> = {
      first: session,
      second: {
        ...session,
        pgn: "1. d4 d5",
        summary: { id: "two", white: "Carol", black: "Dan" },
      },
    };
    const runner = vi.fn().mockResolvedValue(fakeReview());
    const view = render(
      <ReviewPage
        sessionId="first"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        reviewRunner={runner}
        soundPlayer={vi.fn()}
      />,
    );
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
    view.rerender(
      <ReviewPage
        sessionId="second"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        reviewRunner={runner}
        soundPlayer={vi.fn()}
      />,
    );
    expect(screen.queryByRole("slider")).toBeNull();
    await screen.findAllByText("Carol");
    expect(screen.queryByRole("slider")).toBeNull();
  });
  it("renders a deterministic explanation that follows the canonical selected ply", async () => {
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(fakeReview()) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
    // Position 0 has no move, so no explanation exists until one is selected.
    expect(document.querySelector("[data-move-explanation]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /White move e4/ }));
    await screen.findByRole("region", { name: "Move explanation" });
    expect(
      document
        .querySelector("[data-move-explanation]")
        ?.getAttribute("data-move-explanation"),
    ).toBe("best-move");
    expect(screen.getByText("This was the engine's top choice.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Black move Nc6/ }));
    expect(
      document
        .querySelector("[data-move-explanation]")
        ?.getAttribute("data-move-explanation"),
    ).toBe("moderate-eval-drop");
  });

  it("shows a starting-position state and no move explanation at position zero", async () => {
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(fakeReview()) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
    expect(
      screen.getByText("There is no move to explain at the starting position."),
    ).toBeTruthy();
    expect(document.querySelector("[data-move-explanation]")).toBeNull();
  });

  it("keeps the explanation identical across keyboard navigation and a board flip", async () => {
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(fakeReview()) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const afterClick = document.querySelector(
      "[data-move-explanation]",
    )?.textContent;
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(document.querySelector("[data-move-explanation]")?.textContent).toBe(
      afterClick,
    );
    fireEvent.click(screen.getByRole("button", { name: /Flip board/ }));
    expect(document.querySelector("[data-move-explanation]")?.textContent).toBe(
      afterClick,
    );
  });

  it("shows no explanation before analysis, while running, or after cancellation", async () => {
    const pending = Promise.withResolvers<WholeGameReview>();
    const analyzers = [analyzer()];
    renderPage({
      reviewRunner: vi.fn(() => pending.promise),
      analyzerFactory: () => analyzers[0],
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "White move e4" }));
    expect(document.querySelector("[data-move-explanation]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(document.querySelector("[data-move-explanation]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel analysis" }));
    await screen.findByText(/Analysis was cancelled/);
    expect(document.querySelector("[data-move-explanation]")).toBeNull();
  });

  it("clears the previous game's explanation immediately on a session change", async () => {
    const sessions: Record<string, ReviewSessionPayload> = {
      first: session,
      second: {
        ...session,
        pgn: "1. d4 d5",
        summary: { id: "two", white: "Carol", black: "Dan" },
      },
    };
    const runner = vi.fn().mockResolvedValue(fakeReview());
    const view = render(
      <ReviewPage
        sessionId="first"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        reviewRunner={runner}
        soundPlayer={vi.fn()}
      />,
    );
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
    fireEvent.click(screen.getByRole("button", { name: /White move e4/ }));
    await screen.findByRole("region", { name: "Move explanation" });
    view.rerender(
      <ReviewPage
        sessionId="second"
        library={library}
        sessionReader={(id) => sessions[id]}
        analyzerFactory={analyzer}
        reviewRunner={runner}
        soundPlayer={vi.fn()}
      />,
    );
    expect(document.querySelector("[data-move-explanation]")).toBeNull();
    await screen.findAllByText("Carol");
    expect(document.querySelector("[data-move-explanation]")).toBeNull();
  });
});

function cleanReview(): WholeGameReview {
  const position = (index: number, value: number, best: string | null) => ({
    status: "analyzed" as const,
    positionIndex: index,
    followingMovePly: game.moves[index]?.ply ?? null,
    analysis: {
      fen: game.positions[index],
      evaluation: cp(value),
      bestMoveUci: best,
      principalVariationUci: best ? [best] : [],
      limit: {
        requested: { kind: "depth" as const, value: 12 },
        achievedDepth: 12,
      },
      engine: { name: "Stockfish", version: "18" },
    },
  });
  return buildWholeGameReview({
    game,
    positions: [
      position(0, 20, "e2e4"),
      position(1, 25, "e7e5"),
      position(2, 30, "g1f3"),
      position(3, 20, "b8c6"),
      position(4, 25, "f1b5"),
      position(5, 30, null),
    ],
  });
}

function plyLabel() {
  return screen.getByRole("button", { name: "Previous" }).nextElementSibling
    ?.textContent;
}

function boardFen() {
  return screen.getByTestId("board").getAttribute("data-position");
}

function activeKeydownListeners(spy: {
  add: MockInstance<typeof window.addEventListener>;
  remove: MockInstance<typeof window.removeEventListener>;
}) {
  const count = (calls: readonly (readonly unknown[])[]) =>
    calls.filter(([type]) => type === "keydown").length;
  return count(spy.add.mock.calls) - count(spy.remove.mock.calls);
}

describe("keyboard move navigation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("steps one ply per arrow and stops at both ends", async () => {
    renderPage();
    await loaded();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(plyLabel()).toBe("Starting position / 5");
    expect(boardFen()).toBe(game.positions[0]);
    for (let press = 1; press <= 5; press += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(plyLabel()).toBe(`Ply ${press} / 5`);
      expect(boardFen()).toBe(game.positions[press]);
    }
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(plyLabel()).toBe("Ply 5 / 5");
    // It stays reachable, so whoever pressed it does not lose their place.
    const next = screen.getByRole("button", { name: "Next" });
    expect(next.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(next);
    expect(plyLabel()).toBe("Ply 5 / 5");
    for (let press = 4; press >= 0; press -= 1) {
      fireEvent.keyDown(window, { key: "ArrowLeft" });
    }
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(plyLabel()).toBe("Starting position / 5");
  });

  it.each([
    [3, 3],
    // Typed by hand, or meant for a longer game.
    [40, 5],
  ])(
    "opens at the move a link points to and goes on from there (%i)",
    async (initialPly, shown) => {
      renderPage({ initialPly });
      await loaded();
      expect(plyLabel()).toBe(`Ply ${shown} / 5`);
      expect(boardFen()).toBe(game.positions[shown]);
      fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(boardFen()).toBe(game.positions[shown - 1]);
    },
  );

  it("consumes a handled arrow but not modified or unrelated keys", async () => {
    renderPage();
    await loaded();
    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(false);
    expect(
      fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true }),
    ).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowUp" })).toBe(true);
    expect(plyLabel()).toBe("Ply 1 / 5");
  });

  it.each([
    ["input", () => document.createElement("input")],
    ["textarea", () => document.createElement("textarea")],
    [
      "contenteditable",
      () => {
        const element = document.createElement("div");
        element.setAttribute("contenteditable", "true");
        return element;
      },
    ],
  ])("does not navigate while typing in a %s", async (_name, create) => {
    renderPage();
    await loaded();
    const editable = create();
    document.body.append(editable);
    editable.focus();
    fireEvent.keyDown(editable, { key: "ArrowRight" });
    fireEvent.keyDown(editable, { key: "ArrowLeft" });
    expect(plyLabel()).toBe("Starting position / 5");
    // The same key outside the field still navigates.
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(plyLabel()).toBe("Ply 1 / 5");
  });

  it("keeps exactly one shortcut listener and removes it on unmount", async () => {
    const spy = {
      add: vi.spyOn(window, "addEventListener"),
      remove: vi.spyOn(window, "removeEventListener"),
    };
    const view = renderPage();
    await loaded();
    expect(activeKeydownListeners(spy)).toBe(1);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.click(screen.getByRole("button", { name: "Mute move sounds" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(activeKeydownListeners(spy)).toBe(1);
    // One press is one step even after the handler was re-bound.
    expect(plyLabel()).toBe("Ply 2 / 5");
    view.unmount();
    expect(activeKeydownListeners(spy)).toBe(0);
  });

  it("describes the shortcuts accessibly on the navigation controls", async () => {
    renderPage();
    await loaded();
    const previous = screen.getByRole("button", { name: "Previous" });
    const next = screen.getByRole("button", { name: "Next" });
    expect(previous.getAttribute("aria-keyshortcuts")).toBe("ArrowLeft");
    expect(next.getAttribute("aria-keyshortcuts")).toBe("ArrowRight");
    const hintId = next.getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    expect(previous.getAttribute("aria-describedby")).toBe(hintId);
    expect(
      screen
        .getByRole("grid", { name: "Move history" })
        .getAttribute("aria-describedby"),
    ).toBe(hintId);
    expect(document.getElementById(hintId!)?.textContent).toBe(
      "Keyboard: Left Arrow previous move, Right Arrow next move.",
    );
  });

  it("keeps the flipped orientation and selected-move evidence in sync", async () => {
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(cleanReview()) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    await screen.findByRole("slider", { name: /evaluation graph/i });
    fireEvent.click(screen.getByRole("button", { name: /Flip board/ }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByTestId("board").getAttribute("data-orientation")).toBe(
      "black",
    );
    expect(boardFen()).toBe(game.positions[2]);
    expect(screen.getByRole("heading", { name: "1... e5" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /Black move e5/ })
        .getAttribute("aria-current"),
    ).toBe("step");
    expect(
      screen
        .getByRole("slider", { name: /evaluation graph/i })
        .getAttribute("aria-valuenow"),
    ).toBe("2");
  });
});

describe("copy FEN", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function copy() {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy FEN" }));
    });
  }

  it("copies the exact starting, intermediate, and final positions", async () => {
    const writer = vi.fn<(text: string) => Promise<void>>(async () => {});
    renderPage({ clipboardWriter: writer });
    await loaded();
    await copy();
    expect(writer).toHaveBeenLastCalledWith(game.positions[0]);
    expect(
      screen.getByText("Copied FEN of the starting position."),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Black move e5" }));
    await copy();
    expect(writer).toHaveBeenLastCalledWith(game.positions[2]);
    expect(writer.mock.lastCall?.[0]).toBe(boardFen());
    expect(screen.getByText("Copied FEN after ply 2.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "White move Bb5" }));
    await copy();
    expect(writer).toHaveBeenLastCalledWith(game.positions[5]);
    expect(writer).toHaveBeenCalledTimes(3);
  });

  it("copies a custom starting FEN exactly as the game holds it", async () => {
    const fen =
      "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 4 4";
    const customPgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n4... Bc5 5. c3 *`;
    const writer = vi.fn<(text: string) => Promise<void>>(async () => {});
    renderPage({
      clipboardWriter: writer,
      session: { ...session, pgn: customPgn },
    });
    await loaded();
    await copy();
    expect(writer).toHaveBeenLastCalledWith(fen);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await copy();
    expect(writer).toHaveBeenLastCalledWith(
      parsePgnToReviewGame(customPgn).positions[2],
    );
  });

  it("clears a confirmation once the selection moves", async () => {
    renderPage({ clipboardWriter: vi.fn(async () => undefined) });
    await loaded();
    await copy();
    expect(
      screen.getByText("Copied FEN of the starting position."),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.queryByText(/Copied FEN/)).toBeNull();
  });

  it("explains a clipboard failure and offers the FEN for manual copying", async () => {
    renderPage({
      clipboardWriter: vi.fn(async () => {
        throw new DOMException("Denied", "NotAllowedError");
      }),
    });
    await loaded();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await copy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Clipboard access was unavailable");
    const field = screen.getByRole("textbox", {
      name: "Selected position FEN",
    }) as HTMLInputElement;
    expect(field.value).toBe(game.positions[1]);
    expect(field.readOnly).toBe(true);
    expect(screen.queryByText(/Copied FEN/)).toBeNull();
    // Arrow keys inside the manual-copy field move its caret, not the game.
    field.focus();
    fireEvent.keyDown(field, { key: "ArrowRight" });
    expect(plyLabel()).toBe("Ply 1 / 5");
  });

  it("uses the browser clipboard by default and reports its absence", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const view = renderPage();
    await loaded();
    await copy();
    expect(writeText).toHaveBeenCalledWith(game.positions[0]);
    view.unmount();

    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    renderPage();
    await loaded();
    await copy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Clipboard access was unavailable",
    );
  });

  it("is a keyboard-focusable native button that does no network or engine work", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const runner = vi.fn();
    const factory = vi.fn(analyzer);
    renderPage({
      clipboardWriter: vi.fn(async () => undefined),
      reviewRunner: runner,
      analyzerFactory: factory,
    });
    await loaded();
    const button = screen.getByRole("button", { name: "Copy FEN" });
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    button.focus();
    expect(document.activeElement).toBe(button);
    await copy();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(runner).not.toHaveBeenCalled();
    expect(factory).not.toHaveBeenCalled();
  });
});

describe("Markdown report export", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("is offered only for a completed review", async () => {
    const pending = Promise.withResolvers<WholeGameReview>();
    renderPage({ reviewRunner: () => pending.promise });
    await loaded();
    const exportButton = () =>
      screen.queryByRole("button", { name: "Export report (Markdown)" });
    expect(exportButton()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    expect(exportButton()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel analysis" }));
    await screen.findByText(/Analysis was cancelled/);
    expect(exportButton()).toBeNull();
  });

  it("downloads the deterministic report of the completed review without engine work", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const review = cleanReview();
    const before = JSON.stringify(review);
    const runner = vi.fn().mockResolvedValue(review);
    const engine = analyzer();
    const factory = vi.fn(() => engine);
    const downloader = vi.fn();
    renderPage({
      reviewRunner: runner,
      analyzerFactory: factory,
      reportDownloader: downloader,
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    const button = await screen.findByRole("button", {
      name: "Export report (Markdown)",
    });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(downloader).toHaveBeenCalledTimes(2);
    const [first, second] = downloader.mock.calls.map(([file]) => file);
    // The report reads the review's PGN-recorded metadata, not the session
    // summary; this fixture's PGN has no player tags.
    expect(first.filename).toBe("chessed-review-white-vs-black.md");
    expect(first.content).toBe(
      renderReviewReport({ review, headers: game.headers }),
    );
    expect(second).toEqual(first);
    expect(
      screen.getByText(/Report saved as chessed-review-white-vs-black\.md/),
    ).toBeTruthy();
    // Exporting is not analysis: one run, no extra engine, no network.
    expect(runner).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(engine.analyzePosition).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(review)).toBe(before);
    expect(plyLabel()).toBe("Ply 1 / 5");
  });

  it("reports a failed download without disturbing the review", async () => {
    renderPage({
      reviewRunner: vi.fn().mockResolvedValue(cleanReview()),
      reportDownloader: () => {
        throw new Error("Blocked");
      },
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Export report (Markdown)" }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "The report could not be exported",
    );
    expect(screen.queryByText(/Report saved/)).toBeNull();
    expect(
      screen.getByRole("slider", { name: /evaluation graph/i }),
    ).toBeTruthy();
  });

  it("never offers export for a review that does not match the game", async () => {
    const downloader = vi.fn();
    const complete = cleanReview();
    const partial: WholeGameReview = {
      ...complete,
      metadata: { ...complete.metadata, moveCount: 6 },
    };
    renderPage({
      reviewRunner: vi.fn().mockResolvedValue(partial),
      reportDownloader: downloader,
    });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    // The page itself already rejects a review that does not match the game.
    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not be analyzed",
    );
    expect(
      screen.queryByRole("button", { name: "Export report (Markdown)" }),
    ).toBeNull();
    expect(downloader).not.toHaveBeenCalled();
  });

  it("saves a local Markdown blob through the browser by default", async () => {
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return "blob:chessed-report";
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL, revokeObjectURL }),
    );
    const clicks: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this);
    });
    const review = cleanReview();
    renderPage({ reviewRunner: vi.fn().mockResolvedValue(review) });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Analyze Game" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Export report (Markdown)" }),
    );
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toBe("chessed-review-white-vs-black.md");
    expect(clicks[0].getAttribute("href")).toBe("blob:chessed-report");
    expect(clicks[0].isConnected).toBe(false);
    expect(blobs[0].type).toBe("text/markdown;charset=utf-8");
    expect(await blobs[0].text()).toBe(
      renderReviewReport({ review, headers: game.headers }),
    );
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:chessed-report");
  });
});
