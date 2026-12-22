import {
  StorageUnavailableError,
  type LibraryStorage,
  type StorageUnavailableReason,
} from "@/lib/library/storage";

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
