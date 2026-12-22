import { createMemoryStorage } from "@/lib/library/memory-storage";
import {
  StorageUnavailableError,
  type LibraryStorage,
  type StorageUnavailableReason,
} from "@/lib/library/storage";

/** Device storage that works, except for as many `faults` as are left. */
export function unreliableStorage(
  storage: LibraryStorage = createMemoryStorage(),
) {
  const faults = { left: 0 };
  const device: LibraryStorage = {
    ...storage,
    transact: (stores, mode, work) => {
      if (faults.left === 0) return storage.transact(stores, mode, work);
      faults.left -= 1;
      return Promise.reject(new StorageUnavailableError("failed"));
    },
  };
  return { device, faults };
}

/** Device storage that never answers, as when another tab holds on to it. */
export function brokenStorage(
  reason: StorageUnavailableReason = "blocked",
): LibraryStorage {
  return {
    transact: async () => {
      throw new StorageUnavailableError(reason);
    },
    close: () => undefined,
  };
}
