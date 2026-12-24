/** Record collections, with the field that holds each record's own key. */
export const STORE_KEYS = {
  games: "id",
  analyses: "key",
  practice: "key",
} as const;

export type StoreName = keyof typeof STORE_KEYS;
export const STORE_NAMES = Object.keys(STORE_KEYS) as StoreName[];

/**
 * Values read back are `unknown` on purpose: whoever asked must validate them.
 * Only await operations of the same transaction inside a unit of work.
 */
export interface StorageTransaction {
  get(store: StoreName, key: string): Promise<unknown>;
  getAll(store: StoreName): Promise<unknown[]>;
  keys(store: StoreName): Promise<string[]>;
  put(store: StoreName, record: object): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  clear(store: StoreName): Promise<void>;
}

export type TransactionMode = "readonly" | "readwrite";

export interface LibraryStorage {
  /** Commits every write in `work` together, or none of them. */
  transact<T>(
    stores: readonly StoreName[],
    mode: TransactionMode,
    work: (transaction: StorageTransaction) => Promise<T>,
  ): Promise<T>;
  close(): void;
}

const BROWSER_FAULTS: ReadonlySet<string> = new Set([
  "AbortError",
  "InvalidStateError",
  "NotFoundError",
  "NotReadableError",
  "TimeoutError",
  "TransactionInactiveError",
  "UnknownError",
]);

/** The browser ran out of room; nothing from the transaction was written. */
export class StorageQuotaError extends Error {
  constructor() {
    super("The browser has no room left for Chessed's saved games.");
    this.name = "StorageQuotaError";
  }
}

export type StorageUnavailableReason =
  "unsupported" | "blocked" | "newer-version" | "timeout" | "failed";

/** Saved games cannot be reached; existing data is never modified. */
export class StorageUnavailableError extends Error {
  constructor(
    readonly reason: StorageUnavailableReason,
    cause?: unknown,
  ) {
    super(`Saved games are unavailable (${reason}).`, { cause });
    this.name = "StorageUnavailableError";
  }
}

/**
 * Browser faults such as a lost connection or a damaged disk cache become
 * errors callers know how to survive. Anything else is a bug and stays visible.
 */
export function toStorageError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  if (error.name === "QuotaExceededError") return new StorageQuotaError();
  return BROWSER_FAULTS.has(error.name)
    ? new StorageUnavailableError("failed", error)
    : error;
}
