// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GameLibrary, type LibraryChannel } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import type { LibraryStorage } from "@/lib/library/storage";
import type { EngineAnalyzer } from "@/lib/review/interfaces";
import type { ReviewSessionPayload } from "@/lib/review/session-store";
import { unreliableStorage } from "@/test-support/broken-storage";
import {
  cp,
  mate,
  scriptedReview,
  withFailedConfirmation,
} from "@/test-support/review-fixtures";

import { ReviewPage } from "./review-page";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("react-chessboard", () => ({
  Chessboard: ({ options }: { options: { position: string } }) => (
    <div data-testid="board" data-position={options.position} />
  ),
}));

afterEach(cleanup);

const PGN =
  '[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const { game: parsed, review } = scriptedReview(PGN, [
  cp(30),
  cp(30),
  cp(20),
  cp(20),
  cp(10),
  [[cp(0), "g6 Qf3 Nf6"]],
  mate(1),
]);
const payload: ReviewSessionPayload = {
  source: "manual-pgn",
  pgn: PGN,
  createdAt: "2026-10-04T12:00:00.000Z",
};

function createLibrary(
  options: { device?: LibraryStorage | null; channel?: LibraryChannel } = {},
) {
  return new GameLibrary({
    device:
      options.device === undefined ? createMemoryStorage() : options.device,
    channel: options.channel,
    now: () => new Date("2026-10-04T12:00:00.000Z"),
  });
}

async function importGame(library: GameLibrary): Promise<string> {
  return (await library.importGame(payload)).game.id;
}

async function importReviewed(library: GameLibrary): Promise<string> {
  const { game } = await library.importGame(payload);
  await library.saveReview({ game, parsed, review });
  return game.id;
}

/** An analysis that runs until it is cancelled. */
const endless: typeof import("@/lib/analysis/review-game").reviewGame = ({
  signal,
}) =>
  new Promise((_, reject) =>
    signal?.addEventListener("abort", () => reject(signal.reason)),
  );

function analyzer() {
  return {
    analyzePosition: vi.fn(),
    dispose: vi.fn(),
  } satisfies EngineAnalyzer;
}

function open(
  library: GameLibrary,
  id: string,
  options: {
    analyzerFactory?: () => EngineAnalyzer;
    reviewRunner?: typeof import("@/lib/analysis/review-game").reviewGame;
    session?: ReviewSessionPayload;
  } = {},
) {
  return render(
    <ReviewPage
      sessionId={id}
      library={library}
      sessionReader={() => options.session}
      analyzerFactory={options.analyzerFactory ?? analyzer}
      reviewRunner={options.reviewRunner ?? vi.fn(async () => review)}
      soundPlayer={vi.fn()}
    />,
  );
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const savedReview = async (library: GameLibrary, id: string) => {
  const found = await library.getGame(id);
  if (found.status !== "found") throw new Error("The game is gone.");
  return library.loadReview({ game: found.game, parsed });
};

describe("a review that survives the page", () => {
  it("is saved when the analysis finishes and reopened without an engine", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    const first = open(library, id);
    fireEvent.click(await button("Analyze Game"));
    expect(
      await screen.findByText("Review finished. Saved on this device."),
    ).toBeTruthy();
    first.unmount();

    const analyzerFactory = vi.fn(analyzer);
    const reviewRunner = vi.fn();
    open(library, id, { analyzerFactory, reviewRunner });
    await button("Analyze Again");
    expect(screen.getByText(/The engine did not run again/)).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Black move Nf6, Blunder" }),
    ).toBeTruthy();
    expect(analyzerFactory).not.toHaveBeenCalled();
    expect(reviewRunner).not.toHaveBeenCalled();
  });

  it("does not offer analysis before it knows whether a review is saved", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    const lookup = Promise.withResolvers<never>();
    vi.spyOn(library, "loadReview").mockReturnValue(lookup.promise);
    open(library, id);
    expect(await screen.findByText("Looking for a saved review…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Analyze Game" })).toBeNull();
    expect(screen.queryByText(/has not been run/)).toBeNull();
    await act(async () => lookup.reject(new Error("storage broke")));
    // Losing the shortcut must never cost the feature itself.
    expect(await button("Analyze Game")).toBeTruthy();
  });

  it("brings the saved review back when a new analysis is cancelled", async () => {
    const library = createLibrary();
    const id = await importReviewed(library);
    const running = analyzer();
    open(library, id, {
      analyzerFactory: () => running,
      reviewRunner: endless,
    });
    fireEvent.click(await button("Analyze Again"));
    fireEvent.click(await button("Cancel analysis"));
    expect(
      await screen.findByText(
        "The new analysis was cancelled. This is still the saved review.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
    expect(running.dispose).toHaveBeenCalledTimes(1);
    expect(await savedReview(library, id)).toMatchObject({ status: "ready" });
  });

  it("brings the saved review back when a new analysis fails", async () => {
    const library = createLibrary();
    const id = await importReviewed(library);
    open(library, id, {
      reviewRunner: vi.fn().mockRejectedValue(new Error("engine crashed")),
    });
    fireEvent.click(await button("Analyze Again"));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /could not be analyzed.*saved review/,
    );
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
  });

  it("finds a review again whose saving had not finished yet", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    const saving = Promise.withResolvers<void>();
    const save = library.saveReview.bind(library);
    vi.spyOn(library, "saveReview").mockImplementation(async (input) => {
      await saving.promise;
      return save(input);
    });
    open(library, id, {
      reviewRunner: vi.fn(endless).mockResolvedValueOnce(review),
    });
    fireEvent.click(await button("Analyze Game"));
    fireEvent.click(await button("Analyze Again"));
    await act(async () => saving.resolve());
    fireEvent.click(await button("Cancel analysis"));
    expect(
      await screen.findByText(/cancelled. This is still the saved review/),
    ).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
  });

  it("stores nothing for an analysis that was interrupted", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    const view = open(library, id, {
      reviewRunner: () => new Promise(() => undefined),
    });
    fireEvent.click(await button("Analyze Game"));
    await button("Cancel analysis");
    view.unmount();
    expect(await savedReview(library, id)).toEqual({ status: "none" });
  });

  it("shows a review that lacks a double check, but does not keep it", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    open(library, id, {
      reviewRunner: vi.fn(async () => withFailedConfirmation(review)),
    });
    fireEvent.click(await button("Analyze Game"));
    expect(
      await screen.findByText(
        "Review finished. The engine failed while double-checking a move, so this review is not saved. Analyze the game again for a complete one.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
    expect(await button("Analyze Again")).toBeTruthy();
    expect(await savedReview(library, id)).toEqual({ status: "none" });
  });

  it("explains a review it cannot show instead of showing it", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    for (const [lookup, text] of [
      [
        { status: "outdated", completedAt: "2026-09-01T12:00:00.000Z" },
        /reviewed on .*2026.* with an earlier engine setup/,
      ],
      [
        { status: "evicted", completedAt: "2026-09-01T12:00:00.000Z" },
        /engine data .* removed to save space/,
      ],
      [{ status: "damaged" }, /damaged and has been discarded/],
      [{ status: "unavailable" }, /could not check .* saved review/],
    ] as const) {
      vi.spyOn(library, "loadReview").mockResolvedValueOnce(lookup);
      const view = open(library, id);
      expect(await screen.findByText(text)).toBeTruthy();
      expect(await button("Analyze Game")).toBeTruthy();
      expect(screen.queryByText(/^Engine evaluation:/)).toBeNull();
      view.unmount();
    }
  });

  it("says so when a review only lasts as long as the tab", async () => {
    const library = createLibrary({ device: null });
    const id = await importGame(library);
    open(library, id);
    fireEvent.click(await button("Analyze Game"));
    expect(
      await screen.findByText(
        /Kept until you reload or close this tab.*cannot store anything/,
      ),
    ).toBeTruthy();
  });

  it("keeps a review even if the device is lost during the analysis", async () => {
    const { device, faults } = unreliableStorage();
    const library = createLibrary({ device });
    const id = await importGame(library);
    open(library, id, {
      reviewRunner: async () => {
        faults.left = Number.POSITIVE_INFINITY;
        return review;
      },
    });
    fireEvent.click(await button("Analyze Game"));
    expect(
      await screen.findByText(
        /Kept until you reload or close this tab.*cannot store anything/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
    // Leaving for the library and coming back finds it again.
    cleanup();
    open(library, id);
    expect(await button("Analyze Again")).toBeTruthy();
  });

  it("does not undo a choice made while it looks for a saved review", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    const lookup = Promise.withResolvers<{ status: "none" }>();
    vi.spyOn(library, "loadReview").mockReturnValue(lookup.promise);
    open(library, id);
    fireEvent.click(await button("Favorite Alice vs Bob"));
    fireEvent.change(screen.getByLabelText("Your side"), {
      target: { value: "black" },
    });
    await waitFor(async () =>
      expect(await library.getGame(id)).toMatchObject({
        game: { favorite: true, playerColor: "black" },
      }),
    );
    await act(async () => lookup.resolve({ status: "none" }));
    await button("Analyze Game");
    expect(
      (await button("Favorite Alice vs Bob")).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByLabelText<HTMLSelectElement>("Your side").value).toBe(
      "black",
    );
  });

  it("does not save a review for a game that was removed meanwhile", async () => {
    const library = createLibrary();
    const id = await importGame(library);
    open(library, id, {
      reviewRunner: async () => {
        await library.removeGame(id);
        return review;
      },
    });
    fireEvent.click(await button("Analyze Game"));
    expect(
      await screen.findByText(/removed from the library.*was not saved/),
    ).toBeTruthy();
    expect((await library.listGames()).entries).toEqual([]);
  });

  /** One device, and what the second tab does is announced to the first. */
  function openTwoTabs() {
    const device = createMemoryStorage();
    const listeners: ((event: MessageEvent) => void)[] = [];
    const here = createLibrary({
      device,
      channel: {
        postMessage: () => undefined,
        addEventListener: ((_: string, listener: never) =>
          listeners.push(listener)) as LibraryChannel["addEventListener"],
      },
    });
    const elsewhere = createLibrary({
      device,
      channel: {
        postMessage: (data) =>
          listeners.forEach((listener) => listener({ data } as MessageEvent)),
        addEventListener: () => undefined,
      },
    });
    return { here, elsewhere };
  }

  it("picks up a review that finished in another tab", async () => {
    const { elsewhere, here } = openTwoTabs();
    const { game } = await here.importGame(payload);
    open(here, game.id);
    await button("Analyze Game");
    await act(async () => {
      await elsewhere.saveReview({ game, parsed, review });
    });
    expect(await button("Analyze Again")).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
  });

  it("does not miss one that finishes while it is still looking", async () => {
    const { elsewhere, here } = openTwoTabs();
    const { game } = await here.importGame(payload);
    const lookup = Promise.withResolvers<{ status: "none" }>();
    vi.spyOn(here, "loadReview").mockReturnValueOnce(lookup.promise);
    open(here, game.id);
    await screen.findByText("Looking for a saved review…");
    await act(async () => {
      await elsewhere.saveReview({ game, parsed, review });
    });
    await act(async () => lookup.resolve({ status: "none" }));
    expect(await button("Analyze Again")).toBeTruthy();
    expect(screen.getByText(/^Engine evaluation:/)).toBeTruthy();
  });

  it("adopts a game from an older link into the library", async () => {
    const library = createLibrary();
    open(library, "an-old-session-id", { session: payload });
    fireEvent.click(await button("Analyze Game"));
    await screen.findByText("Review finished. Saved on this device.");
    const { entries } = await library.listGames();
    expect(entries).toHaveLength(1);
    expect(entries[0].game.review?.black.blunders).toBe(1);
  });

  it("links to practice for whoever has something to practice", async () => {
    const library = createLibrary();
    const id = await importReviewed(library);
    open(library, id);
    const links = await screen.findAllByRole("link", { name: /Practice/ });
    await waitFor(() =>
      expect(links.map((link) => link.getAttribute("href"))).toContain(
        `/practice/${id}?side=black`,
      ),
    );
  });

  it("lets the reader say which side was theirs", async () => {
    const library = createLibrary();
    const id = await importReviewed(library);
    const { container } = open(library, id);
    const side = await screen.findByLabelText<HTMLSelectElement>("Your side");
    // A pasted game cannot tell, so nobody is addressed as its player.
    expect(side.value).toBe("");
    await screen.findAllByRole("link", { name: "Practice Black's mistake" });
    const orientation = () =>
      container
        .querySelector("[data-board-orientation]")
        ?.getAttribute("data-board-orientation");
    expect(orientation()).toBe("white");

    fireEvent.change(side, { target: { value: "black" } });
    expect(orientation()).toBe("black");
    await screen.findAllByRole("link", { name: "Practice your mistake" });
    expect(await library.getGame(id)).toMatchObject({
      game: { playerColor: "black" },
    });

    fireEvent.change(side, { target: { value: "" } });
    await screen.findAllByRole("link", { name: "Practice Black's mistake" });
    expect(await library.getGame(id)).toMatchObject({
      game: { playerColor: null },
    });
  });

  it("says so when a change to the game could not be kept", async () => {
    const { device, faults } = unreliableStorage();
    const library = createLibrary({ device });
    const id = await importGame(library);
    open(library, id);
    await button("Analyze Game");
    faults.left = Number.POSITIVE_INFINITY;
    fireEvent.click(await button("Favorite Alice vs Bob"));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /could not be saved/,
    );
    fireEvent.change(screen.getByLabelText("Your side"), {
      target: { value: "white" },
    });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
