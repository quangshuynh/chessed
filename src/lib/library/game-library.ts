import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type { WholeGameReview } from "@/lib/review/game-review";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { ReviewSessionPayload } from "@/lib/review/session-store";
import type { PracticeOutcomes } from "@/lib/training/practice-outcome";

import {
  analysisCacheKey,
  contentOfAnalysisKey,
  isCurrentAnalysisKey,
} from "./analysis-profile";
import { createMemoryStorage } from "./memory-storage";
import {
  isExpendable,
  LIBRARY_LIMITS,
  planEviction,
  type LibraryLimits,
  type StoredEvidence,
} from "./retention";
import {
  decodeAnalysis,
  encodeAnalysis,
  lacksConfirmation,
  reviewDescribesGame,
  REVIEW_SUMMARY_VERSION,
  summarizeReview,
  type SavedAnalysis,
} from "./saved-analysis";
import {
  createSavedGame,
  mergeDuplicateImport,
  parseSavedGame,
  recoverSavedGame,
  type SavedGame,
  type SavedReviewSummary,
} from "./saved-game";
import {
  mergePractice,
  parseSavedPractice,
  practiceKey,
  type SavedPractice,
} from "./saved-practice";
import {
  STORE_NAMES,
  StorageQuotaError,
  StorageUnavailableError,
  type LibraryStorage,
  type StorageTransaction,
  type StorageUnavailableReason,
  type StoreName,
  type TransactionMode,
} from "./storage";

/** Where a game lives: on this device, or only in this page's memory. */
export type GameHome = "device" | "tab";
const SIDES: readonly PlayerColor[] = ["white", "black"];

export type TabOnlyReason =
  "disabled" | "unavailable" | "library-full" | "quota";

export type ImportResult = { game: SavedGame; status: "added" | "existing" } & (
  { home: "device" } | { home: "tab"; tabReason: TabOnlyReason }
);

export type GameLookup =
  | { status: "found"; game: SavedGame; home: GameHome }
  | { status: "missing" }
  /** The record exists, but not even its PGN could be read. */
  | { status: "damaged" }
  /** The device could not be asked, so the game may well be there. */
  | { status: "unavailable" };

export type SavedReviewLookup =
  | { status: "ready"; review: WholeGameReview; completedAt: string }
  /** Never analyzed here. */
  | { status: "none" }
  /** Analyzed by another engine build, budget, or methodology. */
  | { status: "outdated"; completedAt: string }
  /** Removed to free space; the game and its results remain. */
  | { status: "evicted"; completedAt: string }
  /** Failed its integrity checks and was discarded. */
  | { status: "damaged" }
  /** The device could not be asked. */
  | { status: "unavailable" };

export type SaveReviewResult =
  | { status: "saved" }
  /** Usable for as long as this page is open, but not stored on the device. */
  | {
      status: "tab-only";
      reason: "tab-game" | "full" | "quota" | "unavailable";
    }
  | {
      status: "not-saved";
      reason: "game-removed" | "incompatible" | "unconfirmed";
    };

export interface LibraryEntry {
  game: SavedGame;
  home: GameHome;
  practice: Record<PlayerColor, SavedPractice | null>;
}

export interface LibraryListing {
  entries: LibraryEntry[];
  /** Ids of stored records that could not be read or rebuilt. */
  unreadable: string[];
  /** Why games on this device are missing here, or null when none are. */
  problem: StorageUnavailableReason | null;
}

export interface LibraryChange {
  kind: "games" | "review" | "practice";
  /** Null when more than one game may have changed. */
  gameId: string | null;
}

interface StoredRecord {
  store: StoreName;
  record: object;
}

/** Everything that was stored for one game, so a removal can be undone. */
export interface RemovedGame {
  home: GameHome;
  records: readonly StoredRecord[];
}

export type LibraryChannel = Pick<
  BroadcastChannel,
  "postMessage" | "addEventListener"
>;

export interface GameLibraryOptions {
  /** Persistent storage, or null when this browser offers none. */
  device: LibraryStorage | null;
  tab?: LibraryStorage;
  /** Whether newly imported games may be kept on the device. */
  saveToDevice?: () => boolean;
  limits?: LibraryLimits;
  now?: () => Date;
  /** Announces changes to Chessed in other tabs. */
  channel?: LibraryChannel | null;
}

function isLibraryChange(value: unknown): value is LibraryChange {
  if (typeof value !== "object" || value === null) return false;
  const { gameId, kind } = value as Partial<LibraryChange>;
  return (
    (kind === "games" || kind === "review" || kind === "practice") &&
    (gameId === null || typeof gameId === "string")
  );
}

/** A summary cannot know whether its evidence is still on file. */
function withEvidenceOnFile(
  game: SavedGame,
  onFile: ReadonlySet<string>,
): SavedGame {
  const { review } = game;
  return review && !onFile.has(review.analysisKey)
    ? { ...game, review: { ...review, evidenceBytes: null } }
    : game;
}

/** Evidence on file, described through the games that use it. */
function storedEvidence(games: readonly SavedGame[]): StoredEvidence[] {
  const byKey = new Map<string, StoredEvidence>();
  for (const { contentKey, favorite, lastOpenedAt, review } of games) {
    if (!review || review.evidenceBytes === null) continue;
    const known = byKey.get(review.analysisKey);
    byKey.set(review.analysisKey, {
      key: review.analysisKey,
      bytes: review.evidenceBytes,
      lastUsedAt:
        known && known.lastUsedAt > lastOpenedAt
          ? known.lastUsedAt
          : lastOpenedAt,
      favorite: favorite || (known?.favorite ?? false),
      usable: isCurrentAnalysisKey(contentKey, review.analysisKey),
    });
  }
  return [...byKey.values()];
}

/** How much of the device's space the library takes up. */
export function libraryUsage(entries: readonly LibraryEntry[]): {
  games: number;
  /** Reviews that open at once. Games with the same moves share one. */
  reviews: number;
  /** All engine evidence, including what no current review can use. */
  evidenceBytes: number;
} {
  const games = entries
    .filter(({ home }) => home === "device")
    .map(({ game }) => game);
  const evidence = storedEvidence(games);
  return {
    games: games.length,
    reviews: evidence.filter(({ usable }) => usable).length,
    evidenceBytes: evidence.reduce((total, { bytes }) => total + bytes, 0),
  };
}

/** Browser storage said no. Anything else is a bug and stays visible. */
function isStorageError(
  error: unknown,
): error is StorageUnavailableError | StorageQuotaError {
  return (
    error instanceof StorageUnavailableError ||
    error instanceof StorageQuotaError
  );
}

/**
 * The one place that reads and writes saved games, engine evidence, and
 * practice results.
 *
 * Device storage is preferred; whenever it is switched off, missing, full, or
 * broken, a game stays usable in this tab instead, and callers are told so they
 * can say it. A device that cannot be asked is never taken for one that holds
 * nothing: lookups answer "unavailable", and changes are rejected.
 */
export class GameLibrary {
  private readonly storages: Partial<Record<GameHome, LibraryStorage>>;
  /** In the order they are asked. */
  private readonly homes: readonly GameHome[];
  private readonly listeners = new Set<(change: LibraryChange) => void>();
  readonly limits: LibraryLimits;
  private readonly now: () => Date;
  private readonly saveToDevice: () => boolean;
  private readonly channel: LibraryChannel | null;
  private problem: StorageUnavailableReason | null;
  /** Set once giving up reviews has made no room for a write. */
  private freeingIsFutile = false;

  constructor(options: GameLibraryOptions) {
    this.storages = {
      device: options.device ?? undefined,
      tab: options.tab ?? createMemoryStorage(),
    };
    this.homes = options.device ? ["device", "tab"] : ["tab"];
    this.problem = options.device ? null : "unsupported";
    this.limits = options.limits ?? LIBRARY_LIMITS;
    this.now = options.now ?? (() => new Date());
    this.saveToDevice = options.saveToDevice ?? (() => true);
    this.channel = options.channel ?? null;
    this.channel?.addEventListener("message", ({ data }: MessageEvent) => {
      if (isLibraryChange(data)) this.deliver(data);
    });
  }

  /** Called for every change, including those made in other tabs. */
  subscribe(listener: (change: LibraryChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async importGame(payload: ReviewSessionPayload): Promise<ImportResult> {
    return this.placeGame(
      createSavedGame({
        payload,
        game: parsePgnToReviewGame(payload.pgn),
        now: this.timestamp(),
      }),
    );
  }

  /**
   * Tries again to keep on the device what so far only this tab has. Null
   * means that this tab has nothing of its own for the game.
   */
  async settleGame(id: string): Promise<ImportResult | null> {
    const game = await this.run("tab", ["games"], "readonly", async (tx) =>
      this.readGame(await tx.get("games", id)),
    );
    return game
      ? this.placeGame({ ...game, lastOpenedAt: this.timestamp() })
      : null;
  }

  async getGame(id: string): Promise<GameLookup> {
    let damaged = false;
    try {
      const found = await this.firstHome(async (home) => {
        const { onFile, value } = await this.run(
          home,
          ["games", "analyses"],
          "readonly",
          async (tx) => ({
            value: await tx.get("games", id),
            onFile: new Set(await tx.keys("analyses")),
          }),
        );
        if (value === undefined) return null;
        const game = this.readGame(value);
        if (!game) damaged = true;
        return game && { game: withEvidenceOnFile(game, onFile), home };
      });
      if (found) return { status: "found", ...found };
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) throw error;
      return { status: "unavailable" };
    }
    return { status: damaged ? "damaged" : "missing" };
  }

  async listGames(): Promise<LibraryListing> {
    const entries = new Map<string, LibraryEntry>();
    const unreadable: string[] = [];
    for (const home of this.homes) {
      const read = await this.run(
        home,
        STORE_NAMES,
        "readonly",
        async (tx) => ({
          games: await tx.getAll("games"),
          practice: await tx.getAll("practice"),
          onFile: new Set(await tx.keys("analyses")),
        }),
      ).catch((error: unknown) => {
        // The listing says so itself; see `problem`.
        if (error instanceof StorageUnavailableError) return null;
        throw error;
      });
      if (!read) continue;
      const practice = new Map(
        read.practice.flatMap((value) => {
          const record = parseSavedPractice(value);
          return record ? [[record.key, record] as const] : [];
        }),
      );
      for (const value of read.games) {
        const game = this.readGame(value);
        if (!game) {
          const id = (value as { id?: unknown } | null)?.id;
          if (typeof id === "string") unreadable.push(id);
        } else if (!entries.has(game.id)) {
          entries.set(game.id, {
            game: withEvidenceOnFile(game, read.onFile),
            home,
            practice: {
              white: practice.get(practiceKey(game.id, "white")) ?? null,
              black: practice.get(practiceKey(game.id, "black")) ?? null,
            },
          });
        }
      }
    }
    return {
      entries: [...entries.values()],
      unreadable,
      problem: this.problem,
    };
  }

  async markOpened(id: string): Promise<void> {
    await this.update(id, { lastOpenedAt: this.timestamp() });
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.update(id, { favorite });
  }

  /** Null means that the reader played neither side. */
  async setPlayerColor(
    id: string,
    playerColor: PlayerColor | null,
  ): Promise<void> {
    await this.update(id, { playerColor });
  }

  /** Rebuilds the saved review, or explains why there is none to show. */
  async loadReview(input: {
    game: SavedGame;
    parsed: ParsedReviewGame;
  }): Promise<SavedReviewLookup> {
    const { contentKey, id, review: known } = input.game;
    const key = analysisCacheKey(contentKey);
    let damaged = false;
    try {
      const found = await this.firstHome(async (home) => {
        const value = await this.run(home, ["analyses"], "readonly", (tx) =>
          tx.get("analyses", key),
        );
        if (value === undefined) return null;
        const review = decodeAnalysis({
          value,
          contentKey,
          game: input.parsed,
        });
        if (review) return { review, analysis: value as SavedAnalysis };
        damaged = true;
        await this.discardEvidence(home, key);
        return null;
      });
      if (found) {
        const { analysis, review } = found;
        if (
          known?.analysisKey !== key ||
          known.summaryVersion !== REVIEW_SUMMARY_VERSION
        ) {
          await this.ifPossible(
            this.update(id, { review: summarizeReview({ review, analysis }) }),
          );
        }
        return { status: "ready", review, completedAt: analysis.completedAt };
      }
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) throw error;
      return { status: "unavailable" };
    }
    if (damaged) return { status: "damaged" };
    if (!known) return { status: "none" };
    return {
      status: known.analysisKey === key ? "evicted" : "outdated",
      completedAt: known.completedAt,
    };
  }

  /** Stores a finished review. Partial or foreign evidence is refused. */
  async saveReview(input: {
    game: SavedGame;
    parsed: ParsedReviewGame;
    review: WholeGameReview;
  }): Promise<SaveReviewResult> {
    const { game, review } = input;
    const analysis = reviewDescribesGame(review, input.parsed)
      ? encodeAnalysis({
          contentKey: game.contentKey,
          review,
          completedAt: this.timestamp(),
        })
      : null;
    if (!analysis) {
      return {
        status: "not-saved",
        reason: lacksConfirmation(review) ? "unconfirmed" : "incompatible",
      };
    }
    const summary = summarizeReview({ review, analysis });

    const stored = await this.saveOnDevice(game.id, analysis, summary);
    if (stored === "quota") {
      // The numbers are small, and worth keeping without what they rest on.
      await this.ifPossible(this.update(game.id, { review: summary }));
    }
    const result: SaveReviewResult =
      stored === "saved"
        ? { status: "saved" }
        : await this.run("tab", ["games", "analyses"], "readwrite", (tx) =>
            this.keepInTab(tx, { game, analysis, summary, reason: stored }),
          );
    if (result.status !== "not-saved") {
      this.announce({ kind: "review", gameId: game.id });
    }
    return result;
  }

  async getPractice(
    gameId: string,
    side: PlayerColor,
  ): Promise<SavedPractice | null> {
    return this.firstHome(async (home) =>
      parseSavedPractice(
        await this.run(home, ["practice"], "readonly", (tx) =>
          tx.get("practice", practiceKey(gameId, side)),
        ),
      ),
    );
  }

  /** Returns where the results went, or null if the game is gone. */
  async recordPractice(input: {
    gameId: string;
    side: PlayerColor;
    outcomes: PracticeOutcomes;
  }): Promise<GameHome | null> {
    const { gameId } = input;
    const recordedIn = await this.firstHome((home) =>
      this.run(home, ["games", "practice"], "readwrite", async (tx) => {
        if ((await tx.get("games", gameId)) === undefined) return null;
        await this.addPractice(tx, input);
        return home;
      }),
    );
    if (recordedIn) this.announce({ kind: "practice", gameId });
    return recordedIn;
  }

  /** Deletes a game with its practice, and its evidence once unshared. */
  async removeGame(id: string): Promise<RemovedGame | null> {
    const taken: Partial<Record<GameHome, readonly StoredRecord[]>> = {};
    // Unless every home can be asked, nobody could say that the game is gone.
    for (const home of this.homes) taken[home] = await this.take(home, id);
    const { device = [], tab = [] } = taken;
    if (device.length + tab.length === 0) return null;
    this.announce({ kind: "games", gameId: id });
    return {
      home: device.length > 0 ? "device" : "tab",
      records: [...tab, ...device],
    };
  }

  /**
   * Undoes a removal and returns where the game is now. Nothing else still has
   * these records, so if the device does not take them, this tab does.
   */
  async restoreGame({ home, records }: RemovedGame): Promise<GameHome> {
    const putInto = async (target: GameHome) => {
      await this.run(target, STORE_NAMES, "readwrite", async (tx) => {
        for (const { record, store } of records) await tx.put(store, record);
      });
      return target;
    };
    const restoredIn = await putInto(home).catch((error: unknown) => {
      if (!isStorageError(error)) throw error;
      return putInto("tab");
    });
    this.announce({ kind: "games", gameId: null });
    return restoredIn;
  }

  async clearAll(): Promise<void> {
    for (const home of this.homes) {
      await this.run(home, STORE_NAMES, "readwrite", async (tx) => {
        for (const store of STORE_NAMES) await tx.clear(store);
      });
    }
    this.announce({ kind: "games", gameId: null });
  }

  /** Frees the bulk of the space while keeping games, results, and practice. */
  async clearEvidence(): Promise<void> {
    for (const home of this.homes) {
      await this.run(home, ["analyses"], "readwrite", (tx) =>
        tx.clear("analyses"),
      );
    }
    this.announce({ kind: "review", gameId: null });
  }

  private timestamp(): string {
    return this.now().toISOString();
  }

  private deliver(change: LibraryChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }

  private announce(change: LibraryChange): void {
    this.deliver(change);
    this.channel?.postMessage(change);
  }

  /** Rejects with `StorageUnavailableError` if that home cannot be used. */
  private async run<T>(
    home: GameHome,
    stores: readonly StoreName[],
    mode: TransactionMode,
    work: (transaction: StorageTransaction) => Promise<T>,
  ): Promise<T> {
    const storage = this.storages[home];
    if (!storage) throw new StorageUnavailableError("unsupported");
    if (home === "tab") return storage.transact(stores, mode, work);
    // A single failed operation may have been bad luck; the rest never recovers
    // while the page is open, and asking again could mean waiting again.
    if (this.problem !== null && this.problem !== "failed") {
      throw new StorageUnavailableError(this.problem);
    }
    try {
      const value = await storage.transact(stores, mode, work);
      this.problem = null;
      return value;
    } catch (error) {
      if (error instanceof StorageUnavailableError) this.problem = error.reason;
      throw error;
    }
  }

  /**
   * The first home that knows the answer. One that cannot be asked has not said
   * no, so its error is thrown unless a later home does know.
   */
  private async firstHome<T>(
    ask: (home: GameHome) => Promise<T | null>,
  ): Promise<T | null> {
    let unreachable: StorageUnavailableError | null = null;
    for (const home of this.homes) {
      try {
        const answer = await ask(home);
        if (answer !== null) return answer;
      } catch (error) {
        if (!(error instanceof StorageUnavailableError)) throw error;
        unreachable = error;
      }
    }
    if (unreachable) throw unreachable;
    return null;
  }

  /** For writes that only save work later, and must not cost anything now. */
  private async ifPossible(write: Promise<unknown>): Promise<void> {
    await write.catch((error: unknown) => {
      if (!isStorageError(error)) throw error;
    });
  }

  private readGame(value: unknown): SavedGame | null {
    return parseSavedGame(value) ?? recoverSavedGame(value, this.timestamp());
  }

  private async readGames(tx: StorageTransaction): Promise<SavedGame[]> {
    const onFile = new Set(await tx.keys("analyses"));
    return (await tx.getAll("games")).flatMap((value) => {
      const game = this.readGame(value);
      return game ? [withEvidenceOnFile(game, onFile)] : [];
    });
  }

  private async update(id: string, change: Partial<SavedGame>): Promise<void> {
    const updated = await this.firstHome((home) =>
      this.run(home, ["games"], "readwrite", async (tx) => {
        const game = this.readGame(await tx.get("games", id));
        if (!game) return null;
        await tx.put("games", { ...game, ...change });
        return true;
      }),
    );
    if (updated) this.announce({ kind: "games", gameId: id });
  }

  private async addPractice(
    tx: StorageTransaction,
    results: { gameId: string; side: PlayerColor; outcomes: PracticeOutcomes },
  ): Promise<void> {
    const key = practiceKey(results.gameId, results.side);
    await tx.put(
      "practice",
      mergePractice({
        ...results,
        saved: parseSavedPractice(await tx.get("practice", key)),
        now: this.timestamp(),
      }),
    );
  }

  private async placeGame(imported: SavedGame): Promise<ImportResult> {
    const { contentKey, id } = imported;
    const inTab = await this.run(
      "tab",
      STORE_NAMES,
      "readonly",
      async (tx) => ({
        game: this.readGame(await tx.get("games", id)),
        analysis: (await tx.get("analyses", analysisCacheKey(contentKey))) as
          SavedAnalysis | undefined,
        practice: [
          parseSavedPractice(
            await tx.get("practice", practiceKey(id, "white")),
          ),
          parseSavedPractice(
            await tx.get("practice", practiceKey(id, "black")),
          ),
        ].filter((record) => record !== null),
      }),
    );
    const candidate = inTab.game
      ? mergeDuplicateImport(inTab.game, imported)
      : imported;

    const stored = await this.importToDevice(candidate, inTab.practice);
    if (typeof stored === "string") {
      await this.run("tab", ["games"], "readwrite", (tx) =>
        tx.put("games", candidate),
      );
      this.announce({ kind: "games", gameId: id });
      return {
        game: candidate,
        status: inTab.game ? "existing" : "added",
        home: "tab",
        tabReason: stored,
      };
    }
    let { game } = stored;
    if (inTab.game) {
      const { analysis } = inTab;
      const { review } = inTab.game;
      await this.take("tab", id);
      if (analysis && review) {
        game = { ...game, review };
        if ((await this.saveOnDevice(id, analysis, review)) !== "saved") {
          await this.run("tab", ["analyses"], "readwrite", (tx) =>
            tx.put("analyses", analysis),
          );
        }
      }
    }
    this.announce({ kind: "games", gameId: id });
    return {
      game,
      status: inTab.game ? "existing" : stored.status,
      home: "device",
    };
  }

  private async importToDevice(
    candidate: SavedGame,
    practice: readonly SavedPractice[],
  ): Promise<
    { game: SavedGame; status: "added" | "existing" } | TabOnlyReason
  > {
    const attempt = () =>
      this.run("device", STORE_NAMES, "readwrite", async (tx) => {
        const saved = this.readGame(await tx.get("games", candidate.id));
        let game: SavedGame;
        if (saved) {
          game = mergeDuplicateImport(saved, candidate);
        } else {
          if (!this.saveToDevice()) return "disabled" as const;
          const games = await this.readGames(tx);
          if (games.length >= this.limits.maxGames) {
            return "library-full" as const;
          }
          // Another game with the same moves may already have been analyzed.
          const twin = games.find(
            ({ contentKey }) => contentKey === candidate.contentKey,
          );
          game = {
            ...candidate,
            review: candidate.review ?? twin?.review ?? null,
          };
        }
        await tx.put("games", game);
        for (const results of practice) await this.addPractice(tx, results);
        return { game, status: saved ? "existing" : "added" } as const;
      });
    try {
      return await this.withRoom(candidate.pgn.length, attempt);
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) throw error;
      return "unavailable";
    }
  }

  private async saveOnDevice(
    gameId: string,
    analysis: SavedAnalysis,
    summary: SavedReviewSummary,
  ): Promise<"saved" | "missing" | "full" | "quota" | "unavailable"> {
    const attempt = () =>
      this.run("device", ["games", "analyses"], "readwrite", async (tx) => {
        const games = await this.readGames(tx);
        if (!games.some(({ id }) => id === gameId)) return "missing" as const;
        const plan = planEviction({
          stored: storedEvidence(games).filter(
            ({ key }) => contentOfAnalysisKey(key) !== analysis.contentKey,
          ),
          incomingBytes: analysis.evidence.length,
          limits: this.limits,
        });
        const played = new Set(games.map(({ contentKey }) => contentKey));
        for (const key of await tx.keys("analyses")) {
          const content = contentOfAnalysisKey(key);
          // Evidence that is replaced, or that no game needs any more, goes
          // along with what has to make room.
          if (
            content === analysis.contentKey ||
            !played.has(content) ||
            plan.evict.includes(key)
          ) {
            await tx.delete("analyses", key);
          }
        }
        if (plan.fits) await tx.put("analyses", analysis);
        for (const game of games) {
          if (game.contentKey === analysis.contentKey) {
            await tx.put("games", { ...game, review: summary });
          }
        }
        return plan.fits ? ("saved" as const) : ("full" as const);
      });
    try {
      return await this.withRoom(analysis.evidence.length, attempt);
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) throw error;
      return "unavailable";
    }
  }

  /** The device did not take a review; this tab does, unless it is unwanted. */
  private async keepInTab(
    tx: StorageTransaction,
    input: {
      game: SavedGame;
      analysis: SavedAnalysis;
      summary: SavedReviewSummary;
      reason: "missing" | "full" | "quota" | "unavailable";
    },
  ): Promise<SaveReviewResult> {
    const { analysis, reason, summary } = input;
    const known = this.readGame(await tx.get("games", input.game.id));
    if (!known && reason === "missing") {
      return { status: "not-saved", reason: "game-removed" };
    }
    await tx.put("analyses", analysis);
    // Without the device, the game itself would be out of reach as well.
    const game = known ?? (reason === "unavailable" ? input.game : null);
    if (game) await tx.put("games", { ...game, review: summary });
    return {
      status: "tab-only",
      reason: known || reason === "missing" ? "tab-game" : reason,
    };
  }

  /**
   * Retries a write once after giving up the oldest evidence. If that was no
   * help, something else fills the disk, and no more is given up for it.
   */
  private async withRoom<T>(
    neededBytes: number,
    write: () => Promise<T>,
  ): Promise<T | "quota"> {
    try {
      const result = await write();
      this.freeingIsFutile = false;
      return result;
    } catch (error) {
      if (!(error instanceof StorageQuotaError)) throw error;
    }
    if (this.freeingIsFutile || !(await this.freeEvidence(neededBytes))) {
      return "quota";
    }
    try {
      return await write();
    } catch (error) {
      if (!(error instanceof StorageQuotaError)) throw error;
      this.freeingIsFutile = true;
      return "quota";
    }
  }

  private freeEvidence(neededBytes: number): Promise<boolean> {
    return this.run(
      "device",
      ["games", "analyses"],
      "readwrite",
      async (tx) => {
        const stored = storedEvidence(await this.readGames(tx));
        const evictable = stored
          .filter(isExpendable)
          .reduce((total, { bytes }) => total + bytes, 0);
        // Browsers reclaim space lazily, so one exact-size slot is rarely
        // enough. Giving up a quarter at once avoids failing again next time.
        const { evict } = planEviction({
          stored,
          incomingBytes: 0,
          limits: this.limits,
          atLeastBytes: Math.min(
            evictable,
            Math.max(neededBytes, evictable / 4),
          ),
        });
        // Nothing may be written here: a full browser refuses that even in a
        // transaction that deletes far more.
        for (const key of evict) await tx.delete("analyses", key);
        return evict.length > 0;
      },
    );
  }

  /** Deletes a game and everything only it needs, and returns all of that. */
  private take(home: GameHome, id: string): Promise<StoredRecord[]> {
    return this.run(home, STORE_NAMES, "readwrite", async (tx) => {
      const game = await tx.get("games", id);
      if (typeof game !== "object" || game === null) return [];
      const records: StoredRecord[] = [{ store: "games", record: game }];
      const moveOut = async (store: StoreName, key: string) => {
        const record = await tx.get(store, key);
        if (typeof record !== "object" || record === null) return;
        records.push({ store, record });
        await tx.delete(store, key);
      };
      await tx.delete("games", id);
      for (const side of SIDES)
        await moveOut("practice", practiceKey(id, side));
      const { contentKey } = game as Partial<SavedGame>;
      const others = await this.readGames(tx);
      if (others.some((other) => other.contentKey === contentKey)) {
        return records;
      }
      for (const key of await tx.keys("analyses")) {
        if (contentOfAnalysisKey(key) === contentKey) {
          await moveOut("analyses", key);
        }
      }
      return records;
    });
  }

  private async discardEvidence(home: GameHome, key: string): Promise<void> {
    await this.run(home, ["analyses"], "readwrite", (tx) =>
      tx.delete("analyses", key),
    );
    await this.ifPossible(
      this.run(home, ["games", "analyses"], "readwrite", async (tx) => {
        for (const game of await this.readGames(tx)) {
          if (game.review?.analysisKey === key) {
            await tx.put("games", { ...game, review: null });
          }
        }
      }),
    );
  }
}
