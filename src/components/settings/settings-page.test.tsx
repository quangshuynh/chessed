// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GameLibrary } from "@/lib/library/game-library";
import { createMemoryStorage } from "@/lib/library/memory-storage";
import type { LibraryStorage } from "@/lib/library/storage";
import {
  readReviewSession,
  saveReviewSession,
} from "@/lib/review/session-store";
import { readPreferences, updatePreferences } from "@/lib/settings/preferences";
import {
  brokenStorage,
  unreliableStorage,
} from "@/test-support/broken-storage";
import { cp, scriptedReview } from "@/test-support/review-fixtures";

import { SettingsPage } from "./settings-page";

function offerStorageManager(value: object | undefined) {
  Object.defineProperty(window.navigator, "storage", {
    configurable: true,
    value,
  });
}

beforeEach(() => offerStorageManager(undefined));
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage"));
});

const PAYLOAD = {
  source: "manual-pgn" as const,
  createdAt: "2026-10-05T12:00:00.000Z",
};

function createLibrary(device: LibraryStorage | null = createMemoryStorage()) {
  return new GameLibrary({ device });
}

/** One analyzed game, one that is not. */
async function fill(library: GameLibrary) {
  const pgn = '[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5';
  const { game } = await library.importGame({ ...PAYLOAD, pgn });
  const { game: parsed, review } = scriptedReview(pgn, [
    cp(30),
    cp(30),
    cp(30),
  ]);
  await library.saveReview({ game, parsed, review });
  await library.importGame({ ...PAYLOAD, pgn: "1. d4 d5" });
  return library;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}
async function open(library = createLibrary()) {
  render(<SettingsPage library={library} />);
  await settle();
}

const setting = (name: string | RegExp) =>
  screen.getByRole<HTMLInputElement>("switch", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await settle();
};
/** The value listed next to a name, such as "2 of 1,000". */
const listed = (name: string) =>
  screen.getByText(name, { selector: "dt" }).nextElementSibling?.textContent;
const gameCount = async (library: GameLibrary) =>
  (await library.listGames()).entries.length;

describe("choices", () => {
  it.each([
    ["Save games on this device", "saveGames"],
    ["Practice inaccuracies too", "practiceInaccuracies"],
    ["Play move sounds", "moveSounds"],
  ] as const)("switches %j and shows how it stands", async (name, key) => {
    await open();
    const before = readPreferences()[key];
    expect(setting(name).checked).toBe(before);
    fireEvent.click(setting(name));
    expect(setting(name).checked).toBe(!before);
    expect(readPreferences()[key]).toBe(!before);
  });

  it("says what becomes of games while saving is off", async () => {
    updatePreferences({ saveGames: false });
    await open(await fill(createLibrary()));
    expect(
      screen.getByText(/gone once you reload or close this tab/).textContent,
    ).toMatch(/Games saved earlier stay/);
    // They are still counted, because they are still there.
    expect(listed("Games")).toBe("2 of 1,000");
  });
});

describe("what is stored", () => {
  it("shows how much there is and how much there may be", async () => {
    await open(await fill(createLibrary()));
    expect(listed("Games")).toBe("2 of 1,000");
    expect(listed("Complete reviews")).toBe("1 of 300");
    expect(listed("Analysis data")).toMatch(/^\d+ KB of 48 MB$/);
  });

  it("keeps up with changes made elsewhere", async () => {
    const library = createLibrary();
    await open(library);
    expect(listed("Games")).toBe("0 of 1,000");
    await fill(library);
    await settle();
    expect(listed("Games")).toBe("2 of 1,000");
  });

  it("says so when the browser stores nothing", async () => {
    await open(createLibrary(null));
    expect(
      screen.getByText(/does not let Chessed store anything/),
    ).toBeTruthy();
    // Numbers and switches about a storage there is not would only confuse.
    expect(screen.queryByText("Complete reviews")).toBeNull();
    expect(screen.queryByRole("switch", { name: /Save games/ })).toBeNull();
    expect(setting("Play move sounds")).toBeTruthy();
  });

  it("does not count games it cannot see", async () => {
    await open(createLibrary(brokenStorage()));
    expect(screen.getByText(/saved games cannot be reached/i)).toBeTruthy();
    expect(screen.queryByText("Complete reviews")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});

describe("removing analysis data", () => {
  it("asks first, because it takes a new analysis to get it back", async () => {
    const library = await fill(createLibrary());
    await open(library);
    await press(/^Remove \d+ KB$/);
    const question = screen.getByRole("group", { name: /analysis of 1 game/ });
    expect(question.textContent).toMatch(/analyzed again/);
    expect(listed("Complete reviews")).toBe("1 of 300");
    expect(document.activeElement).toBe(button("Keep it"));
    await press("Keep it");
    expect(screen.queryByRole("group")).toBeNull();
    expect(document.activeElement).toBe(button(/^Remove \d+ KB$/));
    expect(listed("Complete reviews")).toBe("1 of 300");
  });

  it("keeps games and their results", async () => {
    const library = await fill(createLibrary());
    await open(library);
    await press(/^Remove \d+ KB$/);
    await press("Remove the analysis");
    expect(listed("Complete reviews")).toBe("0 of 300");
    expect(listed("Games")).toBe("2 of 1,000");
    expect(screen.getByRole("status").textContent).toMatch(
      /Analysis data was removed/,
    );
    const { entries } = await library.listGames();
    expect(entries.map(({ game }) => game.review?.white.accuracy)).toContain(
      100,
    );
  });

  it("is not offered while there is none", async () => {
    await open();
    expect(screen.queryByRole("button", { name: /KB/ })).toBeNull();
  });
});

describe("removing everything", () => {
  it("asks first, and can be called off", async () => {
    const library = await fill(createLibrary());
    await open(library);
    await press("Remove all games");
    const question = screen.getByText(/Remove all 2 games/);
    expect(question.textContent).toMatch(/cannot be undone/);
    // The safe answer is the one a stray Enter gives.
    expect(document.activeElement).toBe(button("Keep them"));
    await press("Keep them");
    expect(screen.queryByText(/cannot be undone/)).toBeNull();
    expect(document.activeElement).toBe(button("Remove all games"));
    expect(await gameCount(library)).toBe(2);
  });

  it("removes games, reviews and whatever this tab remembers", async () => {
    const library = await fill(createLibrary());
    saveReviewSession("abc", { ...PAYLOAD, pgn: "1. c4" });
    window.sessionStorage.setItem(
      "chessed.library.query.v1",
      '{"player":"Alice"}',
    );
    updatePreferences({ moveSounds: false });
    await open(library);
    await press("Remove all games");
    await press("Remove 2 games");

    expect(await gameCount(library)).toBe(0);
    expect(listed("Games")).toBe("0 of 1,000");
    expect(readReviewSession("abc")).toBeUndefined();
    expect(window.sessionStorage.length).toBe(0);
    expect(readPreferences().moveSounds).toBe(false);
    const done = screen.getByRole("status");
    expect(done.textContent).toMatch(/All saved games were removed/);
    expect(document.activeElement).toBe(done);
    expect(
      screen.queryByRole("button", { name: "Remove all games" }),
    ).toBeNull();
  });

  it("can remove games that only this tab holds", async () => {
    const library = await fill(createLibrary(null));
    await open(library);
    await press("Remove all games");
    await press("Remove 2 games");
    expect(await gameCount(library)).toBe(0);
  });

  it("says so when it did not work", async () => {
    const { device, faults } = unreliableStorage();
    const library = await fill(createLibrary(device));
    await open(library);
    await press("Remove all games");
    faults.left = 1;
    await press("Remove 2 games");
    expect(screen.getByRole("alert").textContent).toMatch(
      /could not be removed/,
    );
    expect(await gameCount(library)).toBe(2);
  });
});

describe("keeping data when space runs low", () => {
  it("is not offered where the browser has no say in it", async () => {
    await open();
    expect(
      screen.queryByRole("button", { name: /Ask the browser/ }),
    ).toBeNull();
  });

  it("asks the browser only when told to", async () => {
    const persist = vi.fn(async () => true);
    offerStorageManager({ persisted: async () => false, persist });
    await open();
    expect(persist).not.toHaveBeenCalled();
    await press("Ask the browser");
    expect(persist).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/browser has agreed/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Ask the browser/ }),
    ).toBeNull();
  });

  it("explains a refusal and allows another try", async () => {
    offerStorageManager({
      persisted: async () => false,
      persist: async () => false,
    });
    await open();
    await press("Ask the browser");
    expect(screen.getByRole("status").textContent).toMatch(/did not agree/);
    expect(button("Ask the browser")).toBeTruthy();
  });

  it("does not ask again for what was already granted", async () => {
    offerStorageManager({ persisted: async () => true, persist: vi.fn() });
    await open();
    expect(screen.getByText(/browser has agreed/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Ask the browser/ }),
    ).toBeNull();
  });
});
