import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parsePgnToReviewGame, PgnParseError } from "@/lib/chess/pgn";
import type { ReviewSessionPayload } from "@/lib/review/session-store";
import { unreliableStorage } from "@/test-support/broken-storage";
import {
  cp,
  scriptedReview,
  type ScriptedReview,
  withFailedConfirmation,
} from "@/test-support/review-fixtures";

import { analysisCacheKey } from "./analysis-profile";
import {
  GameLibrary,
  libraryUsage,
  type GameLibraryOptions,
  type LibraryChange,
} from "./game-library";
import { LIBRARY_MIGRATIONS, openIndexedDbStorage } from "./indexeddb-storage";
import type { SavedGame } from "./saved-game";
import type { SavedPractice } from "./saved-practice";
import {
  StorageQuotaError,
  StorageUnavailableError,
  type LibraryStorage,
  type StorageTransaction,
} from "./storage";

const START = Date.parse("2026-10-04T12:00:00.000Z");

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length > 0) cleanup.pop()?.();
});

function openDevice(factory = new IDBFactory()): LibraryStorage {
  const storage = openIndexedDbStorage({ factory });
  cleanup.push(() => storage.close());
  return storage;
}

/** Every call to the clock moves it one minute, so order is always visible. */
function createLibrary(options: Partial<GameLibraryOptions> = {}) {
  let minutes = 0;
  return new GameLibrary({
    device: openDevice(),
    now: () => new Date(START + minutes++ * 60_000),
    ...options,
  });
}

const payload = (
  pgn: string,
  extra: Partial<ReviewSessionPayload> = {},
): ReviewSessionPayload => ({
  source: "manual-pgn",
  pgn,
  createdAt: new Date(START).toISOString(),
  ...extra,
});

const tagged = (white: string, moves: string) =>
  `[White "${white}"]\n[Black "Opponent"]\n\n${moves}`;

const SCRIPT = [cp(20), cp(30), cp(25)];
const E4 = scriptedReview(tagged("Alice", "1. e4 e5 *"), SCRIPT);
const D4 = scriptedReview(tagged("Alice", "1. d4 d5 *"), SCRIPT);
const C4 = scriptedReview(tagged("Alice", "1. c4 c5 *"), SCRIPT);

async function importAndReview(library: GameLibrary, source: ScriptedReview) {
  const { game } = await library.importGame(payload(source.game.pgn));
  const saved = await library.saveReview({
    game,
    parsed: source.game,
    review: source.review,
  });
  return { id: game.id, game, saved };
}

const lookup = async (
  library: GameLibrary,
  id: string,
  source: ScriptedReview,
) => {
  const found = await library.getGame(id);
  if (found.status !== "found") throw new Error(`Game is ${found.status}.`);
  return library.loadReview({ game: found.game, parsed: source.game });
};

const usage = async (library: GameLibrary) =>
  libraryUsage((await library.listGames()).entries);

/** Reaches under the library to simulate damage and foreign versions. */
const tamper = (
  storage: LibraryStorage,
  work: (transaction: StorageTransaction) => Promise<unknown>,
) => storage.transact(["games", "analyses", "practice"], "readwrite", work);

describe("importing games", () => {
  it("saves a new game on the device", async () => {
    const factory = new IDBFactory();
    const library = createLibrary({ device: openDevice(factory) });
    const result = await library.importGame(payload(E4.game.pgn));
    expect(result).toMatchObject({ status: "added", home: "device" });

    // A later visit is a new page with a new connection.
    const later = createLibrary({ device: openDevice(factory) });
    expect(await later.getGame(result.game.id)).toEqual({
      status: "found",
      game: result.game,
      home: "device",
    });
  });

  it("recognizes a duplicate and keeps what the user added to it", async () => {
    const library = createLibrary();
    const { id } = await importAndReview(library, E4);
    await library.setFavorite(id, true);
    const again = await library.importGame(
      payload(`${tagged("Alice", "1. e4 {a comment} e5 *")}`),
    );
    expect(again).toMatchObject({ status: "existing", home: "device" });
    expect(again.game).toMatchObject({ id, favorite: true });
    expect(again.game.review).not.toBeNull();
    expect((await library.listGames()).entries).toHaveLength(1);
  });

  it("keeps distinct games that share every move", async () => {
    const library = createLibrary();
    await library.importGame(payload(tagged("Alice", "1. e4 e5 *")));
    await library.importGame(payload(tagged("Carol", "1. e4 e5 *")));
    expect((await library.listGames()).entries).toHaveLength(2);
  });

  it("stores one copy when two tabs import the same game at once", async () => {
    const factory = new IDBFactory();
    const tabs = [0, 1].map(() =>
      createLibrary({ device: openDevice(factory) }),
    );
    const results = await Promise.all(
      tabs.map((tab) => tab.importGame(payload(E4.game.pgn))),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([
      "added",
      "existing",
    ]);
    expect((await tabs[0].listGames()).entries).toHaveLength(1);
  });

  it("rejects an unreadable PGN before storing anything", async () => {
    const library = createLibrary();
    await expect(
      library.importGame(payload("1. e4 e5 2. Ke4")),
    ).rejects.toBeInstanceOf(PgnParseError);
    expect((await library.listGames()).entries).toEqual([]);
  });

  it("never deletes games to make room; extra games stay in this tab", async () => {
    const library = createLibrary({
      limits: { maxGames: 1, maxReviews: 10, maxEvidenceBytes: 1e6 },
    });
    await library.importGame(payload(E4.game.pgn));
    const second = await library.importGame(payload(D4.game.pgn));
    expect(second).toMatchObject({ home: "tab", tabReason: "library-full" });
    expect(await library.getGame(second.game.id)).toMatchObject({
      status: "found",
      home: "tab",
    });
    expect((await library.listGames()).entries.map(({ home }) => home)).toEqual(
      expect.arrayContaining(["device", "tab"]),
    );
  });

  it("respects the choice not to save games on this device", async () => {
    let save = false;
    const library = createLibrary({ saveToDevice: () => save });
    const { id } = await importAndReview(library, E4);
    expect(await library.getGame(id)).toMatchObject({ home: "tab" });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });

    // Turning saving on and opening the game again keeps the finished review.
    save = true;
    const again = await library.importGame(payload(E4.game.pgn));
    expect(again).toMatchObject({ status: "existing", home: "device" });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });
    expect((await library.listGames()).entries).toHaveLength(1);
  });
});

describe("working without device storage", () => {
  it("keeps games for this tab when the browser offers no storage", async () => {
    const library = createLibrary({ device: null });
    const { id } = await importAndReview(library, E4);
    expect(await library.listGames()).toMatchObject({ problem: "unsupported" });
    expect(await library.getGame(id)).toMatchObject({ home: "tab" });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });
  });

  it("falls back once and does not keep retrying a broken database", async () => {
    const transact = vi.fn(async () => {
      throw new StorageUnavailableError("newer-version");
    });
    const library = createLibrary({
      device: { transact, close: () => undefined },
    });
    const result = await library.importGame(payload(E4.game.pgn));
    expect(result).toMatchObject({ home: "tab", tabReason: "unavailable" });
    // Whoever lists games must be able to tell "none" from "out of reach".
    expect(await library.listGames()).toMatchObject({
      entries: [{ home: "tab" }],
      problem: "newer-version",
    });
    await library.getGame(result.game.id);
    expect(transact).toHaveBeenCalledTimes(1);
  });
});

describe("a tab-only game that reaches the device", () => {
  /** Played with in this tab while saving was off. */
  async function workedOnInTab(device: LibraryStorage) {
    const saving = { on: false };
    const library = createLibrary({ device, saveToDevice: () => saving.on });
    const { id } = await importAndReview(library, E4);
    await library.setFavorite(id, true);
    await library.recordPractice({
      gameId: id,
      side: "white",
      outcomes: { 1: { status: "solved", attempts: 1 } },
    });
    saving.on = true;
    return { id, library };
  }

  async function expectEverythingThere(device: LibraryStorage, id: string) {
    const later = createLibrary({ device });
    expect(await later.getGame(id)).toMatchObject({
      home: "device",
      game: { favorite: true },
    });
    expect(await lookup(later, id, E4)).toMatchObject({ status: "ready" });
    expect(await later.getPractice(id, "white")).toMatchObject({
      outcomes: { 1: { status: "solved" } },
    });
  }

  it("takes its review, practice and favorite along", async () => {
    const device = openDevice();
    const { id, library } = await workedOnInTab(device);
    expect(await library.settleGame(id)).toMatchObject({ home: "device" });
    await expectEverythingThere(device, id);
  });

  it("does so even if another tab saved the same game first", async () => {
    const device = openDevice();
    const { id, library } = await workedOnInTab(device);
    await createLibrary({ device }).importGame(payload(E4.game.pgn));
    await createLibrary({ device }).recordPractice({
      gameId: id,
      side: "white",
      outcomes: { 3: { status: "revealed", attempts: 0 } },
    });
    expect(await library.settleGame(id)).toMatchObject({ home: "device" });
    await expectEverythingThere(device, id);
    expect(await library.getPractice(id, "white")).toMatchObject({
      outcomes: { 1: { status: "solved" }, 3: { status: "revealed" } },
    });
  });

  it("keeps the review here when the device has no room for it", async () => {
    const device = openDevice();
    const saving = { on: false };
    const library = createLibrary({
      device,
      saveToDevice: () => saving.on,
      limits: { maxGames: 10, maxReviews: 0, maxEvidenceBytes: 1e6 },
    });
    const { id } = await importAndReview(library, E4);
    saving.on = true;
    expect(await library.settleGame(id)).toMatchObject({ home: "device" });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });
  });
});

describe("reusing engine evidence", () => {
  /** Makes it look as if another engine setup had analyzed the only game. */
  const fileUnderAnotherSetup = (device: LibraryStorage) =>
    tamper(device, async (tx) => {
      const [game] = (await tx.getAll("games")) as SavedGame[];
      const [analysis] = (await tx.getAll("analyses")) as { key: string }[];
      const analysisKey = `${game.contentKey}.0123456789abcdef`;
      await tx.put("games", {
        ...game,
        review: { ...game.review, analysisKey },
      });
      await tx.delete("analyses", analysis.key);
      await tx.put("analyses", { ...analysis, key: analysisKey });
    });

  it("returns an identical review without any engine", async () => {
    const factory = new IDBFactory();
    const first = createLibrary({ device: openDevice(factory) });
    const { id, saved } = await importAndReview(first, E4);
    expect(saved).toEqual({ status: "saved" });

    const later = createLibrary({ device: openDevice(factory) });
    expect(await lookup(later, id, E4)).toEqual({
      status: "ready",
      review: E4.review,
      completedAt: expect.any(String),
    });
  });

  it("knows when a game was never analyzed", async () => {
    const library = createLibrary();
    const { game } = await library.importGame(payload(E4.game.pgn));
    expect(await lookup(library, game.id, E4)).toEqual({ status: "none" });
  });

  it("shares evidence between different games with identical moves", async () => {
    const library = createLibrary();
    await importAndReview(library, E4);
    const pgn = tagged("Carol", "1. e4 e5 *");
    const { game } = await library.importGame(payload(pgn));
    expect(game.review).not.toBeNull();
    expect(
      await library.loadReview({ game, parsed: parsePgnToReviewGame(pgn) }),
    ).toMatchObject({ status: "ready" });
  });

  it("marks evidence from an older configuration as outdated and never shows it", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { id } = await importAndReview(library, E4);
    await fileUnderAnotherSetup(device);
    expect(await lookup(library, id, E4)).toEqual({
      status: "outdated",
      completedAt: expect.any(String),
    });
  });

  it("counts evidence of an older configuration, and removes it with its game", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { id } = await importAndReview(library, E4);
    const { evidenceBytes } = await usage(library);
    await fileUnderAnotherSetup(device);
    // It takes up space, but nothing can be opened from it.
    expect(await usage(library)).toEqual({
      games: 1,
      reviews: 0,
      evidenceBytes,
    });
    await library.removeGame(id);
    expect(
      await device.transact(["analyses"], "readonly", (tx) =>
        tx.keys("analyses"),
      ),
    ).toEqual([]);
  });

  it("leaves the evidence of another setup alone while there is room", async () => {
    const device = openDevice();
    const limits = { maxGames: 10, maxReviews: 2, maxEvidenceBytes: 1e6 };
    const library = createLibrary({ device, limits });
    await importAndReview(library, E4);
    await fileUnderAnotherSetup(device);
    const keys = () =>
      device.transact(["analyses"], "readonly", (tx) => tx.keys("analyses"));
    const [foreign] = await keys();
    // Another tab may still run the version that can use it.
    await importAndReview(library, D4);
    expect(await keys()).toContain(foreign);
    await importAndReview(library, C4);
    expect(await keys()).not.toContain(foreign);
    expect(await usage(library)).toMatchObject({ reviews: 2 });
  });

  it("discards damaged evidence, says so once, and accepts a fresh analysis", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { game, id } = await importAndReview(library, E4);
    await tamper(device, async (tx) => {
      const [analysis] = (await tx.getAll("analyses")) as {
        evidence: string;
      }[];
      await tx.put("analyses", {
        ...analysis,
        evidence: analysis.evidence.replace("20", "21"),
      });
    });
    expect(await lookup(library, id, E4)).toEqual({ status: "damaged" });
    expect(await lookup(library, id, E4)).toEqual({ status: "none" });
    await library.saveReview({
      game,
      parsed: E4.game,
      review: E4.review,
    });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });
  });

  it("drops the least recently opened evidence but keeps the game", async () => {
    const library = createLibrary({
      limits: { maxGames: 10, maxReviews: 2, maxEvidenceBytes: 1e6 },
    });
    const first = await importAndReview(library, E4);
    const second = await importAndReview(library, D4);
    await library.markOpened(first.id);
    await importAndReview(library, C4);
    expect(await lookup(library, second.id, D4)).toEqual({
      status: "evicted",
      completedAt: expect.any(String),
    });
    expect(await lookup(library, first.id, E4)).toMatchObject({
      status: "ready",
    });
    const found = await library.getGame(second.id);
    expect(found).toMatchObject({
      status: "found",
      game: { review: { evidenceBytes: null } },
    });
  });

  it("keeps a review usable in this tab when favorites fill the space", async () => {
    const library = createLibrary({
      limits: { maxGames: 10, maxReviews: 1, maxEvidenceBytes: 1e6 },
    });
    const first = await importAndReview(library, E4);
    await library.setFavorite(first.id, true);
    const second = await importAndReview(library, D4);
    expect(second.saved).toEqual({ status: "tab-only", reason: "full" });
    expect(await lookup(library, second.id, D4)).toMatchObject({
      status: "ready",
    });
    expect(await lookup(library, first.id, E4)).toMatchObject({
      status: "ready",
    });
  });

  it("does not store evidence that the current engine profile did not produce", async () => {
    const library = createLibrary();
    const { game } = await library.importGame(payload(E4.game.pgn));
    const foreign = structuredClone(E4.review);
    const analysis = foreign.moves[0].analysisAfter;
    if (analysis) analysis.engine = { name: "Something else" };
    expect(
      await library.saveReview({
        game,
        parsed: E4.game,
        review: foreign,
      }),
    ).toEqual({ status: "not-saved", reason: "incompatible" });
    expect(await lookup(library, game.id, E4)).toEqual({ status: "none" });
  });

  it("does not store a review that lacks a double check, and says why", async () => {
    const library = createLibrary();
    const { game } = await library.importGame(payload(E4.game.pgn));
    expect(
      await library.saveReview({
        game,
        parsed: E4.game,
        review: withFailedConfirmation(E4.review),
      }),
    ).toEqual({ status: "not-saved", reason: "unconfirmed" });
    expect(await lookup(library, game.id, E4)).toEqual({ status: "none" });
  });

  it("does not bring back a game that was deleted during its analysis", async () => {
    const library = createLibrary();
    const { game } = await library.importGame(payload(E4.game.pgn));
    await library.removeGame(game.id);
    expect(
      await library.saveReview({
        game,
        parsed: E4.game,
        review: E4.review,
      }),
    ).toEqual({ status: "not-saved", reason: "game-removed" });
    expect((await library.listGames()).entries).toEqual([]);
  });

  it("cleans up evidence that no saved game refers to any more", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    await tamper(device, (tx) =>
      tx.put("analyses", { key: "orphan.profile", evidence: "[]" }),
    );
    await importAndReview(library, E4);
    expect(
      await device.transact(["analyses"], "readonly", (tx) =>
        tx.keys("analyses"),
      ),
    ).toEqual([
      analysisCacheKey((await library.listGames()).entries[0].game.contentKey),
    ]);
  });
});

describe("a device that stops answering", () => {
  /** What a later release does in another tab: this one loses its connection. */
  async function newerReleaseOpens(factory: IDBFactory) {
    const newer = openIndexedDbStorage({
      factory,
      migrations: [...LIBRARY_MIGRATIONS, () => undefined],
    });
    cleanup.push(() => newer.close());
    await newer.transact(["games"], "readonly", (tx) => tx.keys("games"));
    return newer;
  }

  async function openedThenLost() {
    const factory = new IDBFactory();
    const library = createLibrary({ device: openDevice(factory) });
    const kept = await importAndReview(library, E4);
    const { game } = await library.importGame(payload(D4.game.pgn));
    const removed = await library.removeGame(
      (await importAndReview(library, C4)).id,
    );
    const newer = await newerReleaseOpens(factory);
    const stored = () =>
      newer.transact(["games", "analyses", "practice"], "readonly", (tx) =>
        Promise.all([
          tx.getAll("games") as Promise<SavedGame[]>,
          tx.keys("analyses"),
          tx.keys("practice"),
        ]),
      );
    return { game, kept, library, removed: removed!, stored };
  }

  it("refuses every change instead of pretending that it happened", async () => {
    const { kept, library, stored } = await openedThenLost();
    const before = await stored();
    const changes: Record<string, () => Promise<unknown>> = {
      favorite: () => library.setFavorite(kept.id, true),
      side: () => library.setPlayerColor(kept.id, "black"),
      remove: () => library.removeGame(kept.id),
      "clear all": () => library.clearAll(),
      "free space": () => library.clearEvidence(),
      practice: () =>
        library.recordPractice({
          gameId: kept.id,
          side: "white",
          outcomes: { 1: { status: "solved", attempts: 1 } },
        }),
    };
    for (const [name, change] of Object.entries(changes)) {
      await expect(change(), name).rejects.toBeInstanceOf(
        StorageUnavailableError,
      );
    }
    expect(await stored()).toEqual(before);
  });

  it("puts a removed game back into this tab if need be", async () => {
    const { library, removed } = await openedThenLost();
    expect(await library.restoreGame(removed)).toBe("tab");
    const [entry] = (await library.listGames()).entries;
    expect(entry).toMatchObject({ home: "tab" });
    expect(await lookup(library, entry.game.id, C4)).toMatchObject({
      status: "ready",
    });
  });

  it("never mistakes a game out of reach for one that is gone", async () => {
    const { kept, library } = await openedThenLost();
    expect(await library.getGame(kept.id)).toEqual({ status: "unavailable" });
    expect(
      await library.loadReview({ game: kept.game, parsed: E4.game }),
    ).toEqual({ status: "unavailable" });
  });

  it("keeps a finished analysis, and its game, for as long as the tab lives", async () => {
    const { game, library } = await openedThenLost();
    expect(
      await library.saveReview({ game, parsed: D4.game, review: D4.review }),
    ).toEqual({ status: "tab-only", reason: "unavailable" });
    expect(await library.getGame(game.id)).toMatchObject({ home: "tab" });
    expect(await lookup(library, game.id, D4)).toMatchObject({
      status: "ready",
    });
    // What is only here can still be worked with here.
    await library.setFavorite(game.id, true);
    expect(
      await library.recordPractice({
        gameId: game.id,
        side: "white",
        outcomes: { 1: { status: "solved", attempts: 1 } },
      }),
    ).toBe("tab");
    expect((await library.listGames()).entries).toMatchObject([
      { home: "tab", game: { id: game.id, favorite: true } },
    ]);
  });

  it("recovers by itself after a single fault", async () => {
    const { device, faults } = unreliableStorage(openDevice());
    const library = createLibrary({ device });
    const { id } = await importAndReview(library, E4);
    faults.left = 1;
    await expect(library.setFavorite(id, true)).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
    await library.setFavorite(id, true);
    faults.left = 1;
    await expect(library.clearAll()).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
    expect(await library.getGame(id)).toMatchObject({
      status: "found",
      game: { favorite: true },
    });
  });

  it("brings a review home that finished while the device was out of reach", async () => {
    const { device, faults } = unreliableStorage(openDevice());
    const library = createLibrary({ device });
    const { game } = await library.importGame(payload(E4.game.pgn));
    faults.left = 1;
    await library.saveReview({ game, parsed: E4.game, review: E4.review });
    expect(await library.settleGame(game.id)).toMatchObject({
      home: "device",
      game: { id: game.id, review: { analysisKey: expect.any(String) } },
    });
    const later = createLibrary({ device });
    expect(await lookup(later, game.id, E4)).toMatchObject({ status: "ready" });
  });

  it("does not leave a copy behind when the game is removed", async () => {
    const { device, faults } = unreliableStorage(openDevice());
    const library = createLibrary({ device });
    const { game } = await library.importGame(payload(E4.game.pgn));
    faults.left = 1;
    await library.saveReview({ game, parsed: E4.game, review: E4.review });
    await library.removeGame(game.id);
    expect(await library.getGame(game.id)).toEqual({ status: "missing" });
  });
});

describe("a full browser", () => {
  /**
   * Real storage that refuses to write beyond its budget. Like Chromium, it
   * counts what was stored before the transaction, so deleting something makes
   * no room for what is written along with it.
   */
  function limitedDevice(budget: { bytes: number }): LibraryStorage {
    const device = openDevice();
    return {
      ...device,
      transact: async (stores, mode, work) => {
        let used = await storedBytes(device);
        return device.transact(stores, mode, (tx) =>
          work({
            ...tx,
            put: async (store, record) => {
              used += JSON.stringify(record).length;
              if (used > budget.bytes) {
                throw new DOMException("full", "QuotaExceededError");
              }
              await tx.put(store, record);
            },
          }),
        );
      },
    };
  }
  const storedBytes = (device: LibraryStorage) =>
    device.transact(["games", "analyses"], "readonly", async (tx) => {
      const records = [
        ...(await tx.getAll("games")),
        ...(await tx.getAll("analyses")),
      ];
      return records.reduce<number>(
        (total, record) => total + JSON.stringify(record).length,
        0,
      );
    });
  const unlimited = () => ({ bytes: Number.POSITIVE_INFINITY });

  it("frees older evidence and tries again", async () => {
    const budget = unlimited();
    const device = limitedDevice(budget);
    const library = createLibrary({ device });
    const first = await importAndReview(library, E4);
    const { game } = await library.importGame(payload(D4.game.pgn));
    // Room for the numbers, but not for the evidence unless other evidence goes.
    budget.bytes = (await storedBytes(device)) + 1_500;
    expect(
      await library.saveReview({ game, parsed: D4.game, review: D4.review }),
    ).toEqual({ status: "saved" });
    expect(await lookup(library, first.id, E4)).toMatchObject({
      status: "evicted",
    });
    expect(await usage(library)).toMatchObject({ games: 2, reviews: 1 });
  });

  it("makes room for another game too", async () => {
    const budget = unlimited();
    const device = limitedDevice(budget);
    const library = createLibrary({ device });
    await importAndReview(library, E4);
    budget.bytes = await storedBytes(device);
    expect(await library.importGame(payload(D4.game.pgn))).toMatchObject({
      status: "added",
      home: "device",
    });
  });

  it("can always be asked to give up engine evidence", async () => {
    const budget = unlimited();
    const library = createLibrary({ device: limitedDevice(budget) });
    const { id } = await importAndReview(library, E4);
    budget.bytes = 0;
    await library.clearEvidence();
    expect(await usage(library)).toMatchObject({
      reviews: 0,
      evidenceBytes: 0,
    });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "evicted" });
  });

  it("stops giving up reviews once that has not helped", async () => {
    const budget = unlimited();
    const library = createLibrary({ device: limitedDevice(budget) });
    for (const move of ["e4", "d4", "c4", "f4", "g3", "b3", "Nf3", "Nc3"]) {
      await importAndReview(
        library,
        scriptedReview(tagged("Alice", `1. ${move} e5 *`), SCRIPT),
      );
    }
    // Something else fills the disk, so nothing Chessed gives up is enough.
    budget.bytes = 0;
    const left: number[] = [];
    for (const move of ["a3", "a4", "h3", "h4"]) {
      const pgn = tagged("Alice", `1. ${move} e5 *`);
      expect(await library.importGame(payload(pgn))).toMatchObject({
        home: "tab",
        tabReason: "quota",
      });
      left.push((await usage(library)).reviews);
    }
    expect(left[0]).toBeGreaterThan(4);
    expect(new Set(left).size).toBe(1);
  });

  it("still shows a saved review when only its headline numbers are stale", async () => {
    const budget = unlimited();
    const device = limitedDevice(budget);
    const library = createLibrary({ device });
    const { id } = await importAndReview(library, E4);
    await tamper(device, async (tx) => {
      const [game] = (await tx.getAll("games")) as SavedGame[];
      await tx.put("games", {
        ...game,
        review: { ...game.review, summaryVersion: "an older one" },
      });
    });
    budget.bytes = 0;
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });
  });

  it("keeps working in this tab when nothing can be freed", async () => {
    const budget = unlimited();
    const library = createLibrary({ device: limitedDevice(budget) });
    const { game } = await library.importGame(payload(E4.game.pgn));
    budget.bytes = 0;
    expect(
      await library.saveReview({
        game,
        parsed: E4.game,
        review: E4.review,
      }),
    ).toEqual({ status: "tab-only", reason: "quota" });
    expect(await lookup(library, game.id, E4)).toMatchObject({
      status: "ready",
    });
    expect(await library.importGame(payload(D4.game.pgn))).toMatchObject({
      home: "tab",
      tabReason: "quota",
    });
  });

  it("still keeps the numbers of a review that does not fit", async () => {
    const budget = unlimited();
    const device = limitedDevice(budget);
    const library = createLibrary({ device });
    const { game } = await library.importGame(payload(E4.game.pgn));
    // A game grows by about 500 characters, its evidence takes 2,000.
    budget.bytes = (await storedBytes(device)) + 1_500;
    expect(
      await library.saveReview({ game, parsed: E4.game, review: E4.review }),
    ).toEqual({ status: "tab-only", reason: "quota" });
    const reloaded = createLibrary({ device });
    expect(await reloaded.getGame(game.id)).toMatchObject({
      home: "device",
      game: { review: { white: { accuracy: expect.any(Number) } } },
    });
    expect(await lookup(reloaded, game.id, E4)).toMatchObject({
      status: "evicted",
    });
  });

  it("reports a refused change instead of pretending it was saved", async () => {
    const budget = unlimited();
    const library = createLibrary({ device: limitedDevice(budget) });
    const { game } = await library.importGame(payload(E4.game.pgn));
    budget.bytes = 0;
    await expect(library.setFavorite(game.id, true)).rejects.toBeInstanceOf(
      StorageQuotaError,
    );
    expect(await library.getGame(game.id)).toMatchObject({
      game: { favorite: false },
    });
  });
});

describe("removing games", () => {
  it("deletes a game with its evidence and practice, and can undo it", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { id } = await importAndReview(library, E4);
    await library.recordPractice({
      gameId: id,
      side: "white",
      outcomes: { 1: { status: "solved", attempts: 1 } },
    });
    const removed = await library.removeGame(id);
    expect(await library.getGame(id)).toEqual({ status: "missing" });
    const leftovers = await device.transact(
      ["games", "analyses", "practice"],
      "readonly",
      async (tx) => [
        ...(await tx.keys("games")),
        ...(await tx.keys("analyses")),
        ...(await tx.keys("practice")),
      ],
    );
    expect(leftovers).toEqual([]);

    await library.restoreGame(removed!);
    expect(await lookup(library, id, E4)).toMatchObject({ status: "ready" });
    expect(await library.getPractice(id, "white")).toMatchObject({
      outcomes: { 1: { status: "solved" } },
    });
  });

  it("keeps shared evidence while another game still uses it", async () => {
    const library = createLibrary();
    const first = await importAndReview(library, E4);
    const pgn = tagged("Carol", "1. e4 e5 *");
    const { game } = await library.importGame(payload(pgn));
    await library.removeGame(first.id);
    expect(
      await library.loadReview({ game, parsed: parsePgnToReviewGame(pgn) }),
    ).toMatchObject({ status: "ready" });
  });

  it("clears everything on request", async () => {
    const library = createLibrary();
    await importAndReview(library, E4);
    await importAndReview(library, D4);
    await library.clearAll();
    expect(await library.listGames()).toEqual({
      entries: [],
      unreadable: [],
      problem: null,
    });
    expect(await usage(library)).toMatchObject({
      games: 0,
      reviews: 0,
      evidenceBytes: 0,
    });
  });

  it("can clear engine evidence alone and keeps games and results", async () => {
    const library = createLibrary();
    const { id } = await importAndReview(library, E4);
    expect(await usage(library)).toMatchObject({ games: 1, reviews: 1 });
    await library.clearEvidence();
    expect(await usage(library)).toMatchObject({
      games: 1,
      reviews: 0,
      evidenceBytes: 0,
    });
    expect(await lookup(library, id, E4)).toMatchObject({ status: "evicted" });
  });
});

describe("damaged games", () => {
  it("rebuilds a record from its PGN when that survived", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { game } = await library.importGame(payload(E4.game.pgn));
    await tamper(device, (tx) =>
      tx.put("games", { id: game.id, pgn: game.pgn, white: 12 }),
    );
    expect(await library.getGame(game.id)).toMatchObject({
      status: "found",
      game: { id: game.id, white: { name: "Alice" } },
    });
    expect(await library.listGames()).toMatchObject({ unreadable: [] });
  });

  it("keeps everything in a damaged record that can still be read", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { id } = await importAndReview(library, E4);
    await library.setFavorite(id, true);
    await library.setPlayerColor(id, "black");
    const before = await library.getGame(id);
    await tamper(device, async (tx) => {
      const game = (await tx.get("games", id)) as SavedGame;
      await tx.put("games", { ...game, timeClass: "hourglass", plyCount: "2" });
    });
    const after = await library.getGame(id);
    expect(after).toEqual({
      ...before,
      game: before.status === "found" && { ...before.game, timeClass: null },
    });
  });

  it("keeps the practice results in a damaged record that can still be read", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { game } = await library.importGame(payload(E4.game.pgn));
    await library.recordPractice({
      gameId: game.id,
      side: "white",
      outcomes: { 1: { status: "solved", attempts: 1 } },
    });
    await tamper(device, async (tx) => {
      const key = `${game.id}:white`;
      const record = (await tx.get("practice", key)) as SavedPractice;
      await tx.put("practice", {
        ...record,
        outcomes: { ...record.outcomes, 3: { status: "dreamt", attempts: 1 } },
      });
    });
    expect(await library.getPractice(game.id, "white")).toMatchObject({
      outcomes: { 1: { status: "solved", attempts: 1 } },
    });
  });

  it("lists the rest and reports a record that cannot be rebuilt", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    await library.importGame(payload(E4.game.pgn));
    await tamper(device, (tx) => tx.put("games", { id: "broken", pgn: 5 }));
    const listing = await library.listGames();
    expect(listing.entries).toHaveLength(1);
    expect(listing.unreadable).toEqual(["broken"]);
    expect(await library.getGame("broken")).toEqual({ status: "damaged" });

    await library.removeGame("broken");
    expect((await library.listGames()).unreadable).toEqual([]);
  });

  it("ignores a damaged practice record instead of failing", async () => {
    const device = openDevice();
    const library = createLibrary({ device });
    const { game } = await library.importGame(payload(E4.game.pgn));
    await tamper(device, (tx) =>
      tx.put("practice", { key: `${game.id}:white`, outcomes: "??" }),
    );
    expect(await library.getPractice(game.id, "white")).toBeNull();
    expect((await library.listGames()).entries[0].practice).toEqual({
      white: null,
      black: null,
    });
  });
});

describe("practice results", () => {
  it("merges results per position and side", async () => {
    const library = createLibrary();
    const { game } = await library.importGame(payload(E4.game.pgn));
    await library.recordPractice({
      gameId: game.id,
      side: "white",
      outcomes: {
        1: { status: "revealed", attempts: 2 },
        3: { status: "skipped", attempts: 0 },
      },
    });
    await library.recordPractice({
      gameId: game.id,
      side: "white",
      outcomes: { 1: { status: "solved", attempts: 1 } },
    });
    expect(await library.getPractice(game.id, "white")).toMatchObject({
      side: "white",
      outcomes: {
        1: { status: "solved", attempts: 1 },
        3: { status: "skipped", attempts: 0 },
      },
    });
    expect(await library.getPractice(game.id, "black")).toBeNull();
    const { entries } = await library.listGames();
    expect(entries[0].practice.white?.outcomes[1].status).toBe("solved");
  });

  it("does not record practice for a game that is gone", async () => {
    const library = createLibrary();
    const { game } = await library.importGame(payload(E4.game.pgn));
    await library.removeGame(game.id);
    await library.recordPractice({
      gameId: game.id,
      side: "white",
      outcomes: { 1: { status: "solved", attempts: 1 } },
    });
    expect(await library.getPractice(game.id, "white")).toBeNull();
  });
});

describe("several tabs", () => {
  /** Two tabs over one database, joined by the browser's own channel type. */
  function twoTabs() {
    const factory = new IDBFactory();
    const name = `library-test-${Math.random()}`;
    return [0, 1].map(() => {
      const channel = new BroadcastChannel(name);
      cleanup.push(() => channel.close());
      return createLibrary({ device: openDevice(factory), channel });
    });
  }

  it("tells other tabs what changed, and itself exactly once", async () => {
    const [here, there] = twoTabs();
    const seenHere: LibraryChange[] = [];
    here.subscribe((change) => seenHere.push(change));
    const arrived = new Promise<LibraryChange>((resolve) =>
      there.subscribe(resolve),
    );
    const { game } = await here.importGame(payload(E4.game.pgn));
    const change = { kind: "games", gameId: game.id };
    expect(await arrived).toEqual(change);
    expect(seenHere).toEqual([change]);
  });

  it("lets another tab pick up a finished review", async () => {
    const [here, there] = twoTabs();
    const { game } = await there.importGame(payload(E4.game.pgn));
    const finished = new Promise<void>((resolve) =>
      there.subscribe((change) => {
        if (change.kind === "review") resolve();
      }),
    );
    await here.saveReview({
      game,
      parsed: E4.game,
      review: E4.review,
    });
    await finished;
    expect(await lookup(there, game.id, E4)).toMatchObject({ status: "ready" });
  });

  it("ignores messages that are not library changes", async () => {
    const name = `library-test-${Math.random()}`;
    const channel = new BroadcastChannel(name);
    const sender = new BroadcastChannel(name);
    cleanup.push(
      () => channel.close(),
      () => sender.close(),
    );
    const library = createLibrary({ channel });
    const seen: LibraryChange[] = [];
    library.subscribe((change) => seen.push(change));
    sender.postMessage("hello");
    sender.postMessage({ kind: "games", gameId: "real" });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen).toEqual([{ kind: "games", gameId: "real" }]);
  });

  it("stops notifying after unsubscribing", async () => {
    const library = createLibrary();
    const listener = vi.fn();
    library.subscribe(listener)();
    await library.importGame(payload(E4.game.pgn));
    expect(listener).not.toHaveBeenCalled();
  });
});
