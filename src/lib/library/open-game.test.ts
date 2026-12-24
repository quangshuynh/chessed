import { describe, expect, it, vi } from "vitest";

import type { ReviewSessionPayload } from "@/lib/review/session-store";
import { unreliableStorage } from "@/test-support/broken-storage";

import { GameLibrary } from "./game-library";
import { importForReview, openGame, toSession } from "./open-game";
import { createMemoryStorage } from "./memory-storage";
import type { SavedGame } from "./saved-game";
import { StorageUnavailableError, type LibraryStorage } from "./storage";

const PAYLOAD: ReviewSessionPayload = {
  source: "manual-pgn",
  pgn: '[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5 2. Nf3',
  createdAt: "2026-10-04T12:00:00.000Z",
};
const createLibrary = (device: LibraryStorage | null = createMemoryStorage()) =>
  new GameLibrary({ device });
const noSession = () => undefined;

describe("opening a game by its id", () => {
  it("finds a saved game and notes that it was opened", async () => {
    let now = new Date("2026-10-04T12:00:00.000Z");
    const library = new GameLibrary({
      device: createMemoryStorage(),
      now: () => now,
    });
    const { game } = await library.importGame(PAYLOAD);
    now = new Date("2026-10-05T12:00:00.000Z");
    const opened = await openGame(game.id, { library, readSession: noSession });
    expect(opened).toMatchObject({
      status: "found",
      home: "device",
      game: { id: game.id, white: { name: "Alice" } },
    });
    expect(opened.status === "found" && opened.parsed.moves).toHaveLength(3);
    await vi.waitFor(async () => {
      const found = await library.getGame(game.id);
      expect(found.status === "found" && found.game.lastOpenedAt).toBe(
        "2026-10-05T12:00:00.000Z",
      );
    });
  });

  it("adopts a game that only this tab's session still knows", async () => {
    const library = createLibrary();
    const opened = await openGame("legacy-session", {
      library,
      readSession: (id) => (id === "legacy-session" ? PAYLOAD : undefined),
    });
    expect(opened).toMatchObject({ status: "found", home: "device" });
    const { entries } = await library.listGames();
    expect(entries.map(({ game }) => game.id)).toEqual([
      opened.status === "found" ? opened.game.id : null,
    ]);
  });

  it("says why a game stays in this tab", async () => {
    const library = createLibrary(null);
    const opened = await openGame("session", {
      library,
      readSession: () => PAYLOAD,
    });
    expect(opened).toMatchObject({ home: "tab", tabReason: "unavailable" });
  });

  it("moves a tab-only game to the device once saving is allowed again", async () => {
    let allowed = false;
    const library = new GameLibrary({
      device: createMemoryStorage(),
      saveToDevice: () => allowed,
    });
    const { game } = await library.importGame(PAYLOAD);
    const open = () => openGame(game.id, { library, readSession: noSession });
    expect(await open()).toMatchObject({ home: "tab", tabReason: "disabled" });
    allowed = true;
    expect(await open()).toMatchObject({ home: "device" });
    expect(await library.listGames()).toMatchObject({
      entries: [{ home: "device" }],
    });
  });

  it("moves a tab copy to the device even if the device has the game", async () => {
    const device = createMemoryStorage();
    let allowed = false;
    const library = new GameLibrary({ device, saveToDevice: () => allowed });
    const { game } = await library.importGame(PAYLOAD);
    await library.setFavorite(game.id, true);
    allowed = true;
    await createLibrary(device).importGame(PAYLOAD);
    const opened = await openGame(game.id, { library, readSession: noSession });
    expect(opened).toMatchObject({ home: "device", game: { favorite: true } });
  });

  it("says when saved moves can no longer be read", async () => {
    const device = createMemoryStorage();
    const library = createLibrary(device);
    const { game } = await library.importGame(PAYLOAD);
    await device.transact(["games"], "readwrite", (tx) =>
      tx.put("games", { ...game, pgn: "1. e4 Qxh7" } satisfies SavedGame),
    );
    expect(
      await openGame(game.id, { library, readSession: noSession }),
    ).toEqual({ status: "unreadable" });
  });

  it("reports a missing game and a session that is not chess", async () => {
    const library = createLibrary();
    expect(
      await openGame("nowhere", { library, readSession: noSession }),
    ).toEqual({ status: "missing" });
    expect(
      await openGame("session", {
        library,
        readSession: () => ({ ...PAYLOAD, pgn: "1. e4 Qxh7" }),
      }),
    ).toEqual({ status: "unreadable" });
  });

  it("still opens a game when the browser's storage breaks unexpectedly", async () => {
    const broken: LibraryStorage = {
      transact: () =>
        Promise.reject(new StorageUnavailableError("failed", "disk on fire")),
      close: () => undefined,
    };
    const opened = await openGame("session", {
      library: createLibrary(broken),
      readSession: () => PAYLOAD,
    });
    expect(opened).toMatchObject({ status: "found", home: "tab" });
    const lost = await openGame("session", {
      library: createLibrary(broken),
      readSession: noSession,
    });
    expect(lost).toEqual({ status: "unavailable", problem: "failed" });
  });

  it("does not pretend a game is missing after a single failed read", async () => {
    const { device, faults } = unreliableStorage();
    const library = createLibrary(device);
    const open = () => openGame("nowhere", { library, readSession: noSession });
    faults.left = 1;
    expect(await open()).toEqual({ status: "unavailable", problem: "failed" });
    expect(await open()).toEqual({ status: "missing" });
  });

  it("does not pretend a game is missing when storage cannot be read", async () => {
    const blocked: LibraryStorage = {
      transact: () => Promise.reject(new StorageUnavailableError("blocked")),
      close: () => undefined,
    };
    expect(
      await openGame("some-id", {
        library: createLibrary(blocked),
        readSession: noSession,
      }),
    ).toEqual({ status: "unavailable", problem: "blocked" });
  });
});

describe("importing a game to review it", () => {
  /** What one tab's session storage would hold. */
  const createSession = () => {
    const sessions = new Map<string, ReviewSessionPayload>();
    return {
      sessions,
      saveSession: (id: string, payload: ReviewSessionPayload) =>
        void sessions.set(id, payload),
      readSession: (id: string) => sessions.get(id),
    };
  };

  it("leaves a game on the device to the library alone", async () => {
    const library = createLibrary();
    const { saveSession, sessions } = createSession();
    const id = await importForReview(PAYLOAD, { library, saveSession });
    expect(await library.getGame(id)).toMatchObject({ status: "found" });
    expect(sessions.size).toBe(0);
  });

  it("lets a game that only this tab keeps survive a reload", async () => {
    const { readSession, saveSession } = createSession();
    const id = await importForReview(PAYLOAD, {
      library: createLibrary(null),
      saveSession,
    });
    // Reloading the page loses everything the library held in memory.
    const reloaded = createLibrary(null);
    expect(
      await openGame(id, { library: reloaded, readSession }),
    ).toMatchObject({ status: "found", home: "tab", game: { id } });
  });

  it("can go back to the session as the same game", async () => {
    const { game } = await createLibrary().importGame({
      ...PAYLOAD,
      source: "chesscom",
      summary: {
        id: "1",
        requestedUsername: "bob",
        white: "Alice",
        black: "Bob",
        blackRating: 1500,
        url: "https://www.chess.com/game/live/123",
      },
    });
    const again = await createLibrary(null).importGame(toSession(game));
    const { id, importedAt, lastOpenedAt, ...known } = game;
    expect(again.game).toMatchObject({ id, ...known });
    expect(known).toMatchObject({
      playerColor: "black",
      externalId: expect.stringContaining("123"),
    });
    expect([importedAt, lastOpenedAt]).not.toContain(undefined);
  });

  it("does not hide what is wrong with a PGN", async () => {
    await expect(
      importForReview(
        { ...PAYLOAD, pgn: "1. e4 e5 2. Ke3" },
        { library: createLibrary(), saveSession: () => undefined },
      ),
    ).rejects.toThrow(/Ke3/);
  });
});
