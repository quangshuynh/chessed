import {
  STORE_KEYS,
  STORE_NAMES,
  StorageUnavailableError,
  toStorageError,
  type LibraryStorage,
  type StorageTransaction,
} from "./storage";

const DATABASE_NAME = "chessed";
const DEFAULT_OPEN_TIMEOUT_MS = 4_000;

/**
 * One step that turns the previous schema into the next. The database version
 * is the number of steps applied, so released steps are never edited: append a
 * new one instead, and it runs once for every existing library.
 *
 * Anything that an older Chessed would misread needs a step as well, even one
 * that changes no record: it shuts out tabs that still run the older version.
 */
export type LibraryMigration = (
  database: IDBDatabase,
  transaction: IDBTransaction,
) => void;

export const LIBRARY_MIGRATIONS: readonly LibraryMigration[] = [
  (database) => {
    for (const name of STORE_NAMES) {
      database.createObjectStore(name, { keyPath: STORE_KEYS[name] });
    }
  },
];

function openError(error: unknown): StorageUnavailableError {
  const name = error instanceof Error ? error.name : "";
  if (name === "VersionError") {
    return new StorageUnavailableError("newer-version", error);
  }
  if (name === "SecurityError" || name === "InvalidStateError") {
    return new StorageUnavailableError("blocked", error);
  }
  return new StorageUnavailableError("failed", error);
}

function openDatabase(input: {
  factory: IDBFactory;
  migrations: readonly LibraryMigration[];
  timeoutMs: number;
}): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = input.factory.open(DATABASE_NAME, input.migrations.length);
    } catch (error) {
      reject(openError(error));
      return;
    }
    let settled = false;
    const timeout = setTimeout(() => {
      settled = true;
      reject(new StorageUnavailableError("timeout"));
    }, input.timeoutMs);
    request.onupgradeneeded = (event) => {
      const { transaction } = request;
      if (!transaction) return;
      try {
        for (const migrate of input.migrations.slice(event.oldVersion)) {
          migrate(request.result, transaction);
        }
      } catch {
        // Aborting restores the previous version and its records.
        transaction.abort();
      }
    };
    request.onerror = () => {
      clearTimeout(timeout);
      reject(openError(request.error));
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      // A late answer would hold a connection nobody is going to use.
      if (settled) request.result.close();
      else resolve(request.result);
    };
  });
}

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function operations(transaction: IDBTransaction): StorageTransaction {
  return {
    get: (name, key) => settle(transaction.objectStore(name).get(key)),
    getAll: (name) => settle(transaction.objectStore(name).getAll()),
    keys: async (name) =>
      (await settle(transaction.objectStore(name).getAllKeys())).map(String),
    put: async (name, record) => {
      await settle(transaction.objectStore(name).put(record));
    },
    delete: async (name, key) => {
      await settle(transaction.objectStore(name).delete(key));
    },
    clear: async (name) => {
      await settle(transaction.objectStore(name).clear());
    },
  };
}

/** Opens lazily, and reopens if the browser drops the connection. */
export function openIndexedDbStorage(options: {
  factory: IDBFactory;
  migrations?: readonly LibraryMigration[];
  openTimeoutMs?: number;
}): LibraryStorage {
  let connection: Promise<IDBDatabase> | null = null;

  function connect(): Promise<IDBDatabase> {
    if (connection) return connection;
    const opening = openDatabase({
      factory: options.factory,
      migrations: options.migrations ?? LIBRARY_MIGRATIONS,
      timeoutMs: options.openTimeoutMs ?? DEFAULT_OPEN_TIMEOUT_MS,
    });
    const forget = () => {
      if (connection === opening) connection = null;
    };
    connection = opening;
    opening.then((database) => {
      database.onclose = forget;
      database.onversionchange = () => {
        // Another tab wants to upgrade or delete the library. Holding on would
        // block it indefinitely.
        database.close();
        forget();
      };
    }, forget);
    return opening;
  }

  async function begin(
    names: readonly string[],
    mode: IDBTransactionMode,
  ): Promise<IDBTransaction> {
    const database = await connect();
    try {
      return database.transaction([...names], mode);
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "InvalidStateError") {
        throw error;
      }
      connection = null;
      return (await connect()).transaction([...names], mode);
    }
  }

  return {
    async transact(names, mode, work) {
      const transaction = await begin(names, mode);
      const committed = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
      // Awaited below; this only stops a failure in `work` from also being
      // reported as an unhandled rejection.
      committed.catch(() => undefined);
      try {
        const result = await work(operations(transaction));
        await committed;
        return result;
      } catch (error) {
        try {
          transaction.abort();
        } catch {
          // Already finished; the browser has rolled it back itself.
        }
        await committed.catch(() => undefined);
        throw toStorageError(
          error ?? transaction.error ?? new StorageUnavailableError("failed"),
        );
      }
    },
    close() {
      const closing = connection;
      connection = null;
      closing?.then(
        (database) => database.close(),
        () => undefined,
      );
    },
  };
}
