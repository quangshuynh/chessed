import {
  STORE_KEYS,
  STORE_NAMES,
  type LibraryStorage,
  type StoreName,
} from "./storage";

type Records = Map<string, object>;

/**
 * Holds games for the lifetime of this page only. It has the same semantics as
 * the persistent storage, so nothing above it needs a second code path.
 */
export function createMemoryStorage(): LibraryStorage {
  const stores = Object.fromEntries(
    STORE_NAMES.map((name) => [name, new Map()]),
  ) as Record<StoreName, Records>;
  let previous: Promise<unknown> = Promise.resolve();

  return {
    transact(names, _mode, work) {
      const run = previous.then(async () => {
        const draft = new Map(
          names.map((name) => [name, new Map(stores[name])]),
        );
        const records = (name: StoreName): Records => {
          const store = draft.get(name);
          if (!store) {
            throw new Error(`"${name}" is not part of this transaction.`);
          }
          return store;
        };
        const result = await work({
          get: async (name, key) => structuredClone(records(name).get(key)),
          getAll: async (name) =>
            [...records(name).entries()]
              .sort(([left], [right]) => (left < right ? -1 : 1))
              .map(([, record]) => structuredClone(record)),
          keys: async (name) => [...records(name).keys()].sort(),
          put: async (name, record) => {
            const key = (record as Record<string, unknown>)[STORE_KEYS[name]];
            records(name).set(String(key), structuredClone(record));
          },
          delete: async (name, key) => void records(name).delete(key),
          clear: async (name) => records(name).clear(),
        });
        for (const [name, store] of draft) stores[name] = store;
        return result;
      });
      previous = run.catch(() => undefined);
      return run;
    },
    close() {},
  };
}
