import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type { WholeGameReview } from "@/lib/review/game-review";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { ReviewSessionPayload } from "@/lib/review/session-store";
import type { PracticeOutcome } from "@/lib/training/practice-outcome";

import { analysisCacheKey, isCurrentAnalysisKey } from "./analysis-profile";
import { createMemoryStorage } from "./memory-storage";
import {
  LIBRARY_LIMITS,
  planEviction,
  type LibraryLimits,
  type StoredEvidence,
} from "./retention";
import {
  decodeAnalysis,
  encodeAnalysis,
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

/** Where a game lives: kept on this device, or only until this tab closes. */
export type GameHome = "device" | "tab";
const HOMES: readonly GameHome[] = ["device", "tab"];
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
  | { status: "damaged" };

export type SavedReviewLookup =
  | { status: "ready"; review: WholeGameReview; completedAt: string }
  /** Never analyzed here. */
  | { status: "none" }
  /** Analyzed by another engine build, budget, or methodology. */
  | { status: "outdated"; completedAt: string }
  /** Removed to free space; the game and its results remain. */
  | { status: "evicted"; completedAt: string }
  /** Failed its integrity checks and was discarded. */
  | { status: "damaged" };

export type SaveReviewResult =
  | { status: "saved" }
  /** Usable until this tab closes, but not stored on the device. */
  | {
      status: "tab-only";
      reason: "tab-game" | "full" | "quota" | "unavailable";
    }
  | { status: "not-saved"; reason: "game-removed" | "incompatible" };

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

export interface LibraryUsage {
  games: number;
  tabOnlyGames: number;
  /** Games whose complete evidence is stored on the device. */
  reviews: number;
  evidenceBytes: number;
  pgnBytes: number;
  limits: LibraryLimits;
}

export interface LibraryChange {
  kind: "games" | "review" | "practice";
  /** Null when more than one game may have changed. */
  gameId: string | null;
}

/** Everything stored for one game, so a removal can be undone. */
export interface RemovedGame {
  home: GameHome;
  records: readonly { store: StoreName; record: object }[];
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

function withoutEvidence(review: SavedReviewSummary): SavedReviewSummary {
  return { ...review, evidenceBytes: null };
}

/** Evidence on file, described through the games that use it. */
function storedEvidence(games: readonly SavedGame[]): StoredEvidence[] {
  const byKey = new Map<string, StoredEvidence>();
  for (const { contentKey, favorite, lastOpenedAt, review } of games) {
    if (
      !review ||
      review.evidenceBytes === null ||
      !isCurrentAnalysisKey(contentKey, review.analysisKey)
    ) {
      continue;
    }
    const known = byKey.get(review.analysisKey);
    byKey.set(review.analysisKey, {
      key: review.analysisKey,
      bytes: review.evidenceBytes,
      lastUsedAt:
        known && known.lastUsedAt > lastOpenedAt
          ? known.lastUsedAt
          : lastOpenedAt,
      favorite: favorite || (known?.favorite ?? false),
    });
  }
  return [...byKey.values()];
}

/**
 * The one place that reads and writes saved games, engine evidence, and
 * practice results.
 *
 * A game lives in exactly one home. Device storage is preferred; whenever it
 * is switched off, missing, full, or broken, the game stays usable in this tab
 * instead, and callers are told so they can say it.
 */
export class GameLibrary {
  private readonly storages: Record<GameHome, LibraryStorage | null>;
  private readonly listeners = new Set<(change: LibraryChange) => void>();
  private readonly limits: LibraryLimits;
  private readonly now: () => Date;
  private readonly saveToDevice: () => boolean;
  private readonly channel: LibraryChannel | null;
  private problem: StorageUnavailableReason | null;

  constructor(options: GameLibraryOptions) {
    this.storages = {
      device: options.device,
      tab: options.tab ?? createMemoryStorage(),
    };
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

  /** Why games cannot be kept on this device, or null when they can. */
  async deviceProblem(): Promise<StorageUnavailableReason | null> {
    await this.run("device", ["games"], "readonly", async () => undefined);
    return this.problem;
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

  /** Tries again to keep a tab-only game on the device. */
  async settleGame(id: string): Promise<ImportResult | null> {
    const inTab = await this.collect("tab", id);
    const game = this.readGame(inTab?.game);
    return game
      ? this.placeGame({ ...game, lastOpenedAt: this.timestamp() })
      : null;
  }

  private async placeGame(imported: SavedGame): Promise<ImportResult> {
    const inTab = await this.collect("tab", imported.id);
    const tabGame = this.readGame(inTab?.game);
    const candidate = tabGame
      ? mergeDuplicateImport(tabGame, imported)
      : imported;

    const stored = await this.importToDevice(candidate, inTab?.others ?? []);
    if (typeof stored === "object") {
      if (inTab) await this.discard("tab", imported.id);
      this.announce({ kind: "games", gameId: imported.id });
      return {
        ...stored,
        status: tabGame ? "existing" : stored.status,
        home: "device",
      };
    }
    await this.run("tab", ["games"], "readwrite", (tx) =>
      tx.put("games", candidate),
    );
    this.announce({ kind: "games", gameId: imported.id });
    return {
      game: candidate,
      status: tabGame ? "existing" : "added",
      home: "tab",
      tabReason: stored,
    };
  }

  async getGame(id: string): Promise<GameLookup> {
    let damaged = false;
    for (const home of HOMES) {
      const raw = await this.run(home, ["games"], "readonly", (tx) =>
        tx.get("games", id),
      );
      if (!raw || raw.value === undefined) continue;
      const game = this.readGame(raw.value);
      if (game) return { status: "found", game, home };
      damaged = true;
    }
    return { status: damaged ? "damaged" : "missing" };
  }

  async listGames(): Promise<LibraryListing> {
    const entries = new Map<string, LibraryEntry>();
    const unreadable: string[] = [];
    for (const home of HOMES) {
      const rows = await this.run(
        home,
        ["games", "practice"],
        "readonly",
        async (tx) => ({
          games: await tx.getAll("games"),
          practice: await tx.getAll("practice"),
        }),
      );
      if (!rows) continue;
      const practice = new Map(
        rows.value.practice.flatMap((value) => {
          const record = parseSavedPractice(value);
          return record ? [[record.key, record] as const] : [];
        }),
      );
      for (const value of rows.value.games) {
        const game = this.readGame(value);
        if (!game) {
          const id = (value as { id?: unknown } | null)?.id;
          if (typeof id === "string") unreadable.push(id);
        } else if (!entries.has(game.id)) {
          entries.set(game.id, {
            game,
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
    await this.update(id, () => ({ lastOpenedAt: this.timestamp() }));
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.update(id, () => ({ favorite }));
  }

  async setPlayerColor(id: string, playerColor: PlayerColor): Promise<void> {
    await this.update(id, () => ({ playerColor }));
  }

  /** Rebuilds the saved review, or explains why there is none to show. */
  async loadReview(input: {
    game: SavedGame;
    parsed: ParsedReviewGame;
  }): Promise<SavedReviewLookup> {
    const { contentKey, id, review: known } = input.game;
    const key = analysisCacheKey(contentKey);
    let damaged = false;
    for (const home of HOMES) {
      const raw = await this.run(home, ["analyses"], "readonly", (tx) =>
        tx.get("analyses", key),
      );
      if (!raw || raw.value === undefined) continue;
      const review = decodeAnalysis({
        value: raw.value,
        contentKey,
        game: input.parsed,
      });
      if (!review) {
        damaged = true;
        await this.discardEvidence(home, key);
        continue;
      }
      const analysis = raw.value as SavedAnalysis;
      if (
        home === "device" &&
        (known?.analysisKey !== key ||
          known.summaryVersion !== REVIEW_SUMMARY_VERSION)
      ) {
        await this.update(id, () => ({
          review: summarizeReview({ review, analysis }),
        }));
      }
      return { status: "ready", review, completedAt: analysis.completedAt };
    }
    if (damaged) return { status: "damaged" };
    if (!known) return { status: "none" };
    return {
      status: isCurrentAnalysisKey(contentKey, known.analysisKey)
        ? "evicted"
        : "outdated",
      completedAt: known.completedAt,
    };
  }

  /** Stores a finished review. Partial or foreign evidence is refused. */
  async saveReview(input: {
    gameId: string;
    parsed: ParsedReviewGame;
    review: WholeGameReview;
  }): Promise<SaveReviewResult> {
    const { gameId, review } = input;
    const found = await this.getGame(gameId);
    if (found.status !== "found") {
      return { status: "not-saved", reason: "game-removed" };
    }
    const analysis = reviewDescribesGame(review, input.parsed)
      ? encodeAnalysis({
          contentKey: found.game.contentKey,
          review,
          completedAt: this.timestamp(),
        })
      : null;
    if (!analysis) return { status: "not-saved", reason: "incompatible" };
    const summary = summarizeReview({ review, analysis });

    const result: SaveReviewResult =
      found.home === "tab"
        ? { status: "tab-only", reason: "tab-game" }
        : await this.saveOnDevice(gameId, analysis, summary);
    if (result.status === "tab-only") {
      await this.run("tab", ["games", "analyses"], "readwrite", async (tx) => {
        await tx.put("analyses", analysis);
        const game = this.readGame(await tx.get("games", gameId));
        if (game) await tx.put("games", { ...game, review: summary });
      });
    }
    if (result.status !== "not-saved") {
      this.announce({ kind: "review", gameId });
    }
    return result;
  }

  async getPractice(
    gameId: string,
    side: PlayerColor,
  ): Promise<SavedPractice | null> {
    for (const home of HOMES) {
      const raw = await this.run(home, ["practice"], "readonly", (tx) =>
        tx.get("practice", practiceKey(gameId, side)),
      );
      const record = parseSavedPractice(raw?.value);
      if (record) return record;
    }
    return null;
  }

  async recordPractice(input: {
    gameId: string;
    side: PlayerColor;
    outcomes: Readonly<Record<string, PracticeOutcome>>;
  }): Promise<void> {
    const { gameId, outcomes, side } = input;
    for (const home of HOMES) {
      const recorded = await this.run(
        home,
        ["games", "practice"],
        "readwrite",
        async (tx) => {
          if ((await tx.get("games", gameId)) === undefined) return false;
          const saved = parseSavedPractice(
            await tx.get("practice", practiceKey(gameId, side)),
          );
          await tx.put(
            "practice",
            mergePractice({
              saved,
              gameId,
              side,
              outcomes,
              now: this.timestamp(),
            }),
          );
          return true;
        },
      );
      if (recorded?.value) {
        this.announce({ kind: "practice", gameId });
        return;
      }
    }
  }

  /** Deletes a game with its practice, and its evidence once unshared. */
  async removeGame(id: string): Promise<RemovedGame | null> {
    for (const home of HOMES) {
      const found = await this.collect(home, id);
      if (!found) continue;
      await this.discard(home, id);
      this.announce({ kind: "games", gameId: id });
      return {
        home,
        records: [{ store: "games", record: found.game }, ...found.others],
      };
    }
    return null;
  }

  async restoreGame(removed: RemovedGame): Promise<void> {
    await this.run(removed.home, STORE_NAMES, "readwrite", async (tx) => {
      for (const { record, store } of removed.records) {
        await tx.put(store, record);
      }
    });
    this.announce({ kind: "games", gameId: null });
  }

  async clearAll(): Promise<void> {
    for (const home of HOMES) {
      await this.run(home, STORE_NAMES, "readwrite", async (tx) => {
        for (const store of STORE_NAMES) await tx.clear(store);
      });
    }
    this.announce({ kind: "games", gameId: null });
  }

  /** Frees the bulk of the space while keeping games, results, and practice. */
  async clearEvidence(): Promise<void> {
    for (const home of HOMES) {
      await this.run(home, ["games", "analyses"], "readwrite", async (tx) => {
        await tx.clear("analyses");
        for (const game of await this.readGames(tx)) {
          if (game.review) {
            await tx.put("games", {
              ...game,
              review: withoutEvidence(game.review),
            });
          }
        }
      });
    }
    this.announce({ kind: "review", gameId: null });
  }

  async usage(): Promise<LibraryUsage> {
    const { entries } = await this.listGames();
    const onDevice = entries
      .filter(({ home }) => home === "device")
      .map(({ game }) => game);
    const evidence = storedEvidence(onDevice);
    return {
      games: onDevice.length,
      tabOnlyGames: entries.length - onDevice.length,
      reviews: onDevice.filter(
        ({ contentKey, review }) =>
          review !== null &&
          review.evidenceBytes !== null &&
          isCurrentAnalysisKey(contentKey, review.analysisKey),
      ).length,
      evidenceBytes: evidence.reduce((total, { bytes }) => total + bytes, 0),
      pgnBytes: onDevice.reduce((total, { pgn }) => total + pgn.length, 0),
      limits: this.limits,
    };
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

  /** Null means that home cannot be used now; every other error is thrown. */
  private async run<T>(
    home: GameHome,
    stores: readonly StoreName[],
    mode: TransactionMode,
    work: (transaction: StorageTransaction) => Promise<T>,
  ): Promise<{ value: T } | null> {
    const storage = this.storages[home];
    // A single failed operation may have been bad luck; the rest never recovers
    // while the page is open, and asking again could mean waiting again.
    const hopeless = this.problem !== null && this.problem !== "failed";
    if (!storage || (home === "device" && hopeless)) return null;
    try {
      const value = await storage.transact(stores, mode, work);
      if (home === "device") this.problem = null;
      return { value };
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) throw error;
      this.problem = error.reason;
      return null;
    }
  }

  private readGame(value: unknown): SavedGame | null {
    return parseSavedGame(value) ?? recoverSavedGame(value, this.timestamp());
  }

  private async readGames(tx: StorageTransaction): Promise<SavedGame[]> {
    return (await tx.getAll("games")).flatMap((value) => {
      const game = this.readGame(value);
      return game ? [game] : [];
    });
  }

  private async update(
    id: string,
    change: (game: SavedGame) => Partial<SavedGame>,
  ): Promise<void> {
    for (const home of HOMES) {
      const updated = await this.run(
        home,
        ["games"],
        "readwrite",
        async (tx) => {
          const game = this.readGame(await tx.get("games", id));
          if (!game) return false;
          await tx.put("games", { ...game, ...change(game) });
          return true;
        },
      );
      if (updated?.value) {
        this.announce({ kind: "games", gameId: id });
        return;
      }
    }
  }

  private async importToDevice(
    candidate: SavedGame,
    companions: RemovedGame["records"],
  ): Promise<
    { game: SavedGame; status: "added" | "existing" } | TabOnlyReason
  > {
    const attempt = () =>
      this.run("device", STORE_NAMES, "readwrite", async (tx) => {
        const saved = this.readGame(await tx.get("games", candidate.id));
        if (saved) {
          const game = mergeDuplicateImport(saved, candidate);
          await tx.put("games", game);
          return { game, status: "existing" as const };
        }
        if (!this.saveToDevice()) return "disabled" as const;
        const games = await this.readGames(tx);
        if (games.length >= this.limits.maxGames) {
          return "library-full" as const;
        }
        // Another game with the same moves may already have been analyzed.
        const twin = games.find(
          ({ contentKey }) => contentKey === candidate.contentKey,
        );
        const game = {
          ...candidate,
          review: candidate.review ?? twin?.review ?? null,
        };
        await tx.put("games", game);
        for (const { record, store } of companions) await tx.put(store, record);
        return { game, status: "added" as const };
      });
    const result = await this.withRoom(candidate.pgn.length, attempt);
    if (result === "quota") return "quota";
    return result ? result.value : "unavailable";
  }

  private async saveOnDevice(
    gameId: string,
    analysis: SavedAnalysis,
    summary: SavedReviewSummary,
  ): Promise<SaveReviewResult> {
    const attempt = () =>
      this.run(
        "device",
        ["games", "analyses"],
        "readwrite",
        async (tx): Promise<SaveReviewResult> => {
          const games = await this.readGames(tx);
          if (!games.some(({ id }) => id === gameId)) {
            return { status: "not-saved", reason: "game-removed" };
          }
          const evidence = storedEvidence(games).filter(
            ({ key }) => key !== analysis.key,
          );
          const plan = planEviction({
            stored: evidence,
            incomingBytes: analysis.evidence.length,
            limits: this.limits,
          });
          const kept = new Set(
            evidence
              .map(({ key }) => key)
              .filter((key) => !plan.evict.includes(key)),
          );
          // Also drops evidence from replaced engine profiles and from games
          // that no longer exist.
          for (const key of await tx.keys("analyses")) {
            if (!kept.has(key)) await tx.delete("analyses", key);
          }
          if (plan.fits) await tx.put("analyses", analysis);
          for (const game of games) {
            if (game.contentKey === analysis.contentKey) {
              await tx.put("games", {
                ...game,
                review: plan.fits ? summary : withoutEvidence(summary),
              });
            } else if (
              game.review &&
              plan.evict.includes(game.review.analysisKey)
            ) {
              await tx.put("games", {
                ...game,
                review: withoutEvidence(game.review),
              });
            }
          }
          return plan.fits
            ? { status: "saved" }
            : { status: "tab-only", reason: "full" };
        },
      );
    const result = await this.withRoom(analysis.evidence.length, attempt);
    if (result === "quota") return { status: "tab-only", reason: "quota" };
    return result?.value ?? { status: "tab-only", reason: "unavailable" };
  }

  /** Retries a write once after giving up the oldest evidence. */
  private async withRoom<T>(
    neededBytes: number,
    write: () => Promise<T>,
  ): Promise<T | "quota"> {
    try {
      return await write();
    } catch (error) {
      if (!(error instanceof StorageQuotaError)) throw error;
    }
    try {
      return (await this.freeEvidence(neededBytes)) ? await write() : "quota";
    } catch (error) {
      if (!(error instanceof StorageQuotaError)) throw error;
      return "quota";
    }
  }

  private async freeEvidence(neededBytes: number): Promise<boolean> {
    const freed = await this.run(
      "device",
      ["games", "analyses"],
      "readwrite",
      async (tx) => {
        const games = await this.readGames(tx);
        const evidence = storedEvidence(games);
        const evictable = evidence
          .filter(({ favorite }) => !favorite)
          .reduce((total, { bytes }) => total + bytes, 0);
        // Browsers reclaim space lazily, so one exact-size slot is rarely
        // enough. Giving up a quarter at once avoids failing again next time.
        const { evict } = planEviction({
          stored: evidence,
          incomingBytes: 0,
          limits: this.limits,
          atLeastBytes: Math.min(
            evictable,
            Math.max(neededBytes, evictable / 4),
          ),
        });
        for (const key of evict) await tx.delete("analyses", key);
        for (const game of games) {
          if (game.review && evict.includes(game.review.analysisKey)) {
            await tx.put("games", {
              ...game,
              review: withoutEvidence(game.review),
            });
          }
        }
        return evict.length > 0;
      },
    );
    return freed?.value ?? false;
  }

  /** Reads a game and everything stored only for it. */
  private async collect(
    home: GameHome,
    id: string,
  ): Promise<{ game: object; others: RemovedGame["records"] } | null> {
    const found = await this.run(home, STORE_NAMES, "readonly", async (tx) => {
      const game = await tx.get("games", id);
      if (typeof game !== "object" || game === null) return null;
      const others: { store: StoreName; record: object }[] = [];
      const add = async (store: StoreName, key: string) => {
        const record = await tx.get(store, key);
        if (typeof record === "object" && record !== null) {
          others.push({ store, record });
        }
      };
      const { contentKey } = game as Partial<SavedGame>;
      if (typeof contentKey === "string") {
        await add("analyses", analysisCacheKey(contentKey));
      }
      for (const side of SIDES) await add("practice", practiceKey(id, side));
      return { game, others };
    });
    return found?.value ?? null;
  }

  private async discard(home: GameHome, id: string): Promise<void> {
    await this.run(home, STORE_NAMES, "readwrite", async (tx) => {
      const game = (await tx.get("games", id)) as
        Partial<SavedGame> | undefined;
      await tx.delete("games", id);
      for (const side of SIDES) {
        await tx.delete("practice", practiceKey(id, side));
      }
      const contentKey = game?.contentKey;
      if (typeof contentKey !== "string") return;
      const shared = (await this.readGames(tx)).some(
        (other) => other.contentKey === contentKey,
      );
      if (!shared) await tx.delete("analyses", analysisCacheKey(contentKey));
    });
  }

  private async discardEvidence(home: GameHome, key: string): Promise<void> {
    await this.run(home, ["games", "analyses"], "readwrite", async (tx) => {
      await tx.delete("analyses", key);
      for (const game of await this.readGames(tx)) {
        if (game.review?.analysisKey === key) {
          await tx.put("games", { ...game, review: null });
        }
      }
    });
  }
}
