/**
 * The engine build and search budgets behind every review.
 *
 * These constants drive the searches themselves and also identify saved
 * evidence, so a change here can never leave an old analysis looking current.
 */

/** The unmodified files vendored in `public/stockfish`. */
export const ENGINE_FILES = {
  loader: "/stockfish/stockfish-18-lite-single.js",
  wasm: "/stockfish/stockfish-18-lite-single.wasm",
} as const;

/** Chessed's own starter; the loader reads the engine's address after "#". */
export const WORKER_URL = `/stockfish-worker.js#${encodeURIComponent(ENGINE_FILES.wasm)}`;

/** What those files are. */
export const ENGINE_BUILD = {
  /** Reported by the engine itself in its UCI `id name` line. */
  name: "Stockfish 18 Lite WASM",
  version: "18",
  packageVersion: "18.0.8",
  wasmSha256:
    "a8fbc05ec6920b56d7485826dcb02c5ffd2826bcbf751cf973046f237a9096f1",
  /** Engine defaults; Chessed only ever changes MultiPV, per search. */
  options: { threads: 1, hashMegabytes: 16 },
} as const;

/** Name shown to people, without the build suffix. */
export const ENGINE_DISPLAY_NAME = "Stockfish 18 Lite";

export const REVIEW_SEARCH_PLAN = {
  version: "chessed-search-plan-v1",
  /** Every non-terminal position. */
  baseline: { depth: 12, candidates: 1 },
  /** Positions whose classification needs ranked alternatives. */
  enrichment: { depth: 12, candidates: 3 },
  /** Near-boundary Great candidates only. */
  confirmation: { depth: 16, candidates: 3 },
  /**
   * The hash table carries over between positions of one game, so evidence is
   * reproducible for a complete game but not for a position taken out of it.
   */
  hash: "shared-within-game",
} as const;
