import { describe, expect, it, vi } from "vitest";

import type { ReviewSessionPayload } from "@/lib/review/session-store";

import { GameLibrary } from "./game-library";
import { openGame } from "./open-game";
import { createMemoryStorage } from "./memory-storage";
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
    expect(await library.usage()).toMatchObject({ games: 1, tabOnlyGames: 0 });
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
    expect(lost).toEqual({ status: "unavailable" });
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
    ).toEqual({ status: "unavailable" });
  });
});
