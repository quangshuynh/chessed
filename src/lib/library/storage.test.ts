import { forceCloseDatabase, IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LIBRARY_MIGRATIONS,
  openIndexedDbStorage,
  type LibraryMigration,
} from "./indexeddb-storage";
import { createMemoryStorage } from "./memory-storage";
import {
  StorageQuotaError,
  StorageUnavailableError,
  type LibraryStorage,
} from "./storage";

const game = <T extends object>(id: string, extra?: T) =>
  ({ id, ...extra }) as { id: string } & T;

const open: LibraryStorage[] = [];
function track(storage: LibraryStorage): LibraryStorage {
  open.push(storage);
  return storage;
}
afterEach(() => {
  while (open.length > 0) open.pop()?.close();
});

const read = (storage: LibraryStorage, id: string) =>
  storage.transact(["games"], "readonly", (tx) => tx.get("games", id));

describe.each([
  ["memory", () => createMemoryStorage()],
  ["IndexedDB", () => openIndexedDbStorage({ factory: new IDBFactory() })],
])("%s storage", (_name, create) => {
  it("stores, lists, replaces, and deletes records by their own key", async () => {
    const storage = track(create());
    await storage.transact(["games", "analyses"], "readwrite", async (tx) => {
      await tx.put("games", game("b", { favorite: false }));
      await tx.put("games", game("a", { favorite: false }));
      await tx.put("analyses", { key: "k1", evidence: "[]" });
    });
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a", { favorite: true })),
    );
    const result = await storage.transact(
      ["games", "analyses"],
      "readonly",
      async (tx) => ({
        all: await tx.getAll("games"),
        keys: await tx.keys("analyses"),
        missing: await tx.get("games", "zzz"),
      }),
    );
    expect(result.all).toEqual([
      game("a", { favorite: true }),
      game("b", { favorite: false }),
    ]);
    expect(result.keys).toEqual(["k1"]);
    expect(result.missing).toBeUndefined();

    await storage.transact(["games"], "readwrite", (tx) =>
      tx.delete("games", "a"),
    );
    expect(await read(storage, "a")).toBeUndefined();
    await storage.transact(["games"], "readwrite", (tx) => tx.clear("games"));
    expect(await read(storage, "b")).toBeUndefined();
  });

  it("hands out copies, so callers cannot edit stored data in place", async () => {
    const storage = track(create());
    const original = game("a", { nested: { value: 1 } });
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", original),
    );
    original.nested = { value: 2 };
    const first = (await read(storage, "a")) as typeof original;
    expect(first).toEqual(game("a", { nested: { value: 1 } }));
    first.nested.value = 3;
    expect(await read(storage, "a")).toEqual(
      game("a", { nested: { value: 1 } }),
    );
  });

  it("undoes every write when a transaction fails part-way", async () => {
    const storage = track(create());
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("kept", { version: 1 })),
    );
    await expect(
      storage.transact(["games", "practice"], "readwrite", async (tx) => {
        await tx.put("games", game("kept", { version: 2 }));
        await tx.put("games", game("new"));
        await tx.put("practice", { key: "p" });
        throw new Error("interrupted");
      }),
    ).rejects.toThrow("interrupted");
    expect(await read(storage, "kept")).toEqual(game("kept", { version: 1 }));
    expect(await read(storage, "new")).toBeUndefined();
  });

  it("keeps concurrent read-modify-write transactions apart", async () => {
    const storage = track(create());
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("counter", { value: 0 })),
    );
    await Promise.all(
      Array.from({ length: 10 }, () =>
        storage.transact(["games"], "readwrite", async (tx) => {
          const current = (await tx.get("games", "counter")) as {
            value: number;
          };
          await tx.put("games", game("counter", { value: current.value + 1 }));
        }),
      ),
    );
    expect(await read(storage, "counter")).toEqual(
      game("counter", { value: 10 }),
    );
  });

  it("rejects writes to a store the transaction did not name", async () => {
    const storage = track(create());
    await expect(
      storage.transact(["games"], "readwrite", (tx) =>
        tx.put("analyses", { key: "k" }),
      ),
    ).rejects.toThrow();
  });
});

describe("IndexedDB connections", () => {
  it("keeps data when it is closed and opened again", async () => {
    const factory = new IDBFactory();
    const first = openIndexedDbStorage({ factory });
    await first.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a")),
    );
    first.close();
    expect(await read(track(openIndexedDbStorage({ factory })), "a")).toEqual(
      game("a"),
    );
  });

  it("upgrades an older database step by step without losing records", async () => {
    const factory = new IDBFactory();
    const older = openIndexedDbStorage({ factory });
    await older.transact(["games"], "readwrite", async (tx) => {
      await tx.put("games", game("a", { favourite: true }));
      await tx.put("games", game("b", { favourite: false }));
    });
    older.close();

    // A later release that renames a field in every stored game.
    const rename: LibraryMigration = (_database, transaction) => {
      const store = transaction.objectStore("games");
      store.openCursor().onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>)
          .result;
        if (!cursor) return;
        const { favourite, ...rest } = cursor.value;
        cursor.update({ ...rest, favorite: favourite });
        cursor.continue();
      };
    };
    const newer = track(
      openIndexedDbStorage({
        factory,
        migrations: [...LIBRARY_MIGRATIONS, rename],
      }),
    );
    expect(
      await newer.transact(["games"], "readonly", (tx) => tx.getAll("games")),
    ).toEqual([game("a", { favorite: true }), game("b", { favorite: false })]);
  });

  it("leaves everything as it was when an upgrade step fails", async () => {
    const factory = new IDBFactory();
    const older = openIndexedDbStorage({ factory });
    await older.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a")),
    );
    older.close();

    const broken = openIndexedDbStorage({
      factory,
      migrations: [
        ...LIBRARY_MIGRATIONS,
        (_database, transaction) => {
          transaction.objectStore("games").clear();
          throw new Error("bad migration");
        },
      ],
    });
    await expect(read(broken, "a")).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
    expect(await read(track(openIndexedDbStorage({ factory })), "a")).toEqual(
      game("a"),
    );
  });

  it("refuses a database written by a newer Chessed and leaves it untouched", async () => {
    const factory = new IDBFactory();
    const newer = openIndexedDbStorage({
      factory,
      migrations: [...LIBRARY_MIGRATIONS, () => undefined],
    });
    await newer.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a")),
    );
    newer.close();

    const current = openIndexedDbStorage({ factory });
    await expect(read(current, "a")).rejects.toMatchObject({
      name: "StorageUnavailableError",
      reason: "newer-version",
    });
    const reopened = track(
      openIndexedDbStorage({
        factory,
        migrations: [...LIBRARY_MIGRATIONS, () => undefined],
      }),
    );
    expect(await read(reopened, "a")).toEqual(game("a"));
  });

  it("steps aside so another tab can upgrade, then reports the new version", async () => {
    const factory = new IDBFactory();
    const thisTab = track(openIndexedDbStorage({ factory }));
    await thisTab.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a")),
    );

    const otherTab = track(
      openIndexedDbStorage({
        factory,
        migrations: [...LIBRARY_MIGRATIONS, () => undefined],
      }),
    );
    expect(await read(otherTab, "a")).toEqual(game("a"));
    await expect(read(thisTab, "a")).rejects.toMatchObject({
      reason: "newer-version",
    });
  });

  it("reconnects after the browser closes the connection unexpectedly", async () => {
    const factory = new IDBFactory();
    const databases: IDBDatabase[] = [];
    const openDatabase = factory.open.bind(factory);
    vi.spyOn(factory, "open").mockImplementation((...args) => {
      const request = openDatabase(...args);
      request.addEventListener("success", () => databases.push(request.result));
      return request;
    });
    const storage = track(openIndexedDbStorage({ factory }));
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a")),
    );
    forceCloseDatabase(databases[0] as never);
    expect(await read(storage, "a")).toEqual(game("a"));
    expect(databases).toHaveLength(2);
  });

  it("gives up instead of hanging when the browser never answers", async () => {
    const factory = new IDBFactory();
    vi.spyOn(factory, "open").mockReturnValue({} as IDBOpenDBRequest);
    const storage = openIndexedDbStorage({ factory, openTimeoutMs: 5 });
    await expect(read(storage, "a")).rejects.toMatchObject({
      reason: "timeout",
    });
  });

  it("reports storage that the browser forbids", async () => {
    const factory = new IDBFactory();
    vi.spyOn(factory, "open").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    await expect(
      read(openIndexedDbStorage({ factory }), "a"),
    ).rejects.toMatchObject({ reason: "blocked" });
  });

  it("recognizes a full disk and keeps what was already stored", async () => {
    const storage = track(openIndexedDbStorage({ factory: new IDBFactory() }));
    await storage.transact(["games"], "readwrite", (tx) =>
      tx.put("games", game("a", { size: "small" })),
    );
    await expect(
      storage.transact(["games"], "readwrite", async (tx) => {
        await tx.put("games", game("a", { size: "huge" }));
        throw new DOMException("disk full", "QuotaExceededError");
      }),
    ).rejects.toBeInstanceOf(StorageQuotaError);
    expect(await read(storage, "a")).toEqual(game("a", { size: "small" }));
  });
});
