import { useCallback, useEffect, useRef, useState } from "react";

import type { GameAnalysisProgress } from "@/lib/analysis/game";
import type { reviewGame } from "@/lib/analysis/review-game";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type {
  GameLibrary,
  SavedReviewLookup,
  SaveReviewResult,
} from "@/lib/library/game-library";
import {
  openGame,
  withRecord,
  type FoundGame,
  type OpenedGame,
} from "@/lib/library/open-game";
import type { SavedPractice } from "@/lib/library/saved-practice";
import type { WholeGameReview } from "@/lib/review/game-review";
import type { EngineAnalyzer, EngineFactory } from "@/lib/review/interfaces";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { ReviewSessionPayload } from "@/lib/review/session-store";

/** A saved review that exists, existed, or might exist, but cannot be shown. */
export type UnusableReview = Exclude<
  SavedReviewLookup,
  { status: "ready" | "none" }
>;

export type SavingResult =
  SaveReviewResult | { status: "not-saved"; reason: "failed" };

export type ReviewOrigin =
  | { kind: "saved"; completedAt: string }
  /** `saving` is null until the library has answered. */
  | { kind: "fresh"; saving: SavingResult | null };

/** How an analysis ended when it did not finish. */
export type Interruption =
  { status: "cancelled" } | { status: "failed"; message: string };

export type GameReviewState =
  | { status: "checking" }
  | { status: "idle"; unusable: UnusableReview | null }
  | {
      status: "running";
      progress: GameAnalysisProgress;
      /** Percent of the engine that has arrived, or null once it is here. */
      loading: number | null;
    }
  | Interruption
  | {
      status: "complete";
      review: WholeGameReview;
      origin: ReviewOrigin;
      /** Set when a newer analysis was started but did not replace this one. */
      interruption: Interruption | null;
    };

type CompleteReview = Extract<GameReviewState, { status: "complete" }>;

export type PracticeRecords = Record<PlayerColor, SavedPractice | null>;

interface Snapshot {
  id: string;
  opened: OpenedGame;
  review: GameReviewState;
  practice: PracticeRecords;
}

interface Run {
  controller: AbortController;
  analyzer: EngineAnalyzer;
  /** What was on screen before, in case this run does not finish. */
  previous: CompleteReview | null;
}

const NO_PRACTICE: PracticeRecords = { white: null, black: null };

function describeFailure(error: unknown): string {
  if (error instanceof Error && error.name === "EngineInitializationError") {
    return "Stockfish could not be loaded. Check your connection, then try again.";
  }
  if (error instanceof Error && error.name === "EngineTimeoutError") {
    return "Stockfish took too long to analyze a position. Please try again.";
  }
  return "The game could not be analyzed. Please try again.";
}

function reviewMatchesGame(
  review: WholeGameReview,
  game: ParsedReviewGame,
): boolean {
  return (
    review.metadata.moveCount === game.moves.length &&
    review.moves.length === game.moves.length &&
    review.moves.every((move, index) => move.ply === game.moves[index]?.ply)
  );
}

/** Only a review the library still holds may stand in for an unfinished one. */
function isKept({ origin }: CompleteReview): boolean {
  return (
    origin.kind === "saved" ||
    origin.saving?.status === "saved" ||
    origin.saving?.status === "tab-only"
  );
}

/** Whether a review saved elsewhere should appear here. */
function awaitsReview({ status }: GameReviewState): boolean {
  return status !== "running" && status !== "complete";
}

/** Losing the shortcut must never cost the feature, so this never fails. */
async function findSavedReview(
  library: GameLibrary,
  { game, parsed }: Pick<FoundGame, "game" | "parsed">,
): Promise<GameReviewState> {
  const saved = await library
    .loadReview({ game, parsed })
    .catch((): SavedReviewLookup => ({ status: "unavailable" }));
  switch (saved.status) {
    case "ready":
      return {
        status: "complete",
        review: saved.review,
        origin: { kind: "saved", completedAt: saved.completedAt },
        interruption: null,
      };
    case "none":
      return { status: "idle", unusable: null };
    default:
      return { status: "idle", unusable: saved };
  }
}

async function readPractice(
  library: GameLibrary,
  gameId: string,
): Promise<PracticeRecords> {
  const [white, black] = await Promise.all([
    library.getPractice(gameId, "white").catch(() => null),
    library.getPractice(gameId, "black").catch(() => null),
  ]);
  return { white, black };
}

/**
 * One game and its review: opened from the library, restored without an
 * engine when possible, analyzed only on request, and saved when finished.
 */
export function useGameReview(options: {
  id: string;
  library: GameLibrary | null;
  readSession: (id: string) => ReviewSessionPayload | undefined;
  analyzerFactory: EngineFactory;
  reviewRunner: typeof reviewGame;
}) {
  const { analyzerFactory, id, library, readSession, reviewRunner } = options;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const runRef = useRef<Run | null>(null);
  // Nothing of the previous game may show, not even for one frame.
  const current = snapshot?.id === id ? snapshot : null;

  const update = useCallback(
    (change: (current: Snapshot) => Partial<Snapshot>) =>
      setSnapshot((known) =>
        known?.id === id ? { ...known, ...change(known) } : known,
      ),
    [id],
  );

  const stopRun = useCallback((): Run | null => {
    const run = runRef.current;
    if (!run) return null;
    runRef.current = null;
    run.controller.abort(new DOMException("Analysis cancelled", "AbortError"));
    run.analyzer.dispose();
    return run;
  }, []);

  useEffect(() => {
    if (!library) return;
    let active = true;
    async function load(source: GameLibrary) {
      const opened = await openGame(id, {
        library: source,
        readSession,
      }).catch((): OpenedGame => ({
        status: "unavailable",
        problem: "failed",
      }));
      if (!active) return;
      setSnapshot({
        id,
        opened,
        review: { status: "checking" },
        practice: NO_PRACTICE,
      });
      if (opened.status !== "found") return;
      const [review, practice] = await Promise.all([
        findSavedReview(source, opened),
        readPractice(source, opened.game.id),
      ]);
      if (!active) return;
      // Anything newer that arrived meanwhile stays, as do the reader's changes
      // to the game.
      update(({ review: shown }) =>
        shown.status === "checking" ? { review, practice } : {},
      );
    }
    void load(library);
    return () => {
      active = false;
      stopRun();
    };
  }, [id, library, readSession, stopRun, update]);

  const found = current?.opened.status === "found" ? current.opened : null;
  const gameId = found?.game.id;
  const parsed = found?.parsed;
  const review = current?.review;
  const unreviewed = review !== undefined && awaitsReview(review);

  // Another tab can finish a review, mark a favorite, or record practice while
  // this page is open.
  useEffect(() => {
    if (!library || !gameId || !parsed) return;
    let active = true;
    async function refresh(
      source: GameLibrary,
      openGameId: string,
      moves: ParsedReviewGame,
    ) {
      const latest = await source.getGame(openGameId).catch(() => null);
      if (!active || latest?.status !== "found") return;
      const practice = await readPractice(source, openGameId);
      const arrived = unreviewed
        ? await findSavedReview(source, { game: latest.game, parsed: moves })
        : null;
      if (!active) return;
      update(({ opened, review: shown }) => ({
        practice,
        ...(opened.status === "found" && {
          opened: withRecord(opened, latest),
        }),
        ...(arrived?.status === "complete" &&
          awaitsReview(shown) && { review: arrived }),
      }));
    }
    const unsubscribe = library.subscribe((change) => {
      if (change.gameId === null || change.gameId === gameId) {
        void refresh(library, gameId, parsed);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [gameId, library, parsed, unreviewed, update]);

  function endWithout(
    previous: CompleteReview | null,
    interruption: Interruption,
  ) {
    update(() => ({
      review:
        previous && isKept(previous)
          ? { ...previous, interruption }
          : interruption,
    }));
  }

  /** The review may be on screen, or behind an analysis started over it. */
  function noteSaving(finished: WholeGameReview, saving: SavingResult) {
    const settle = (shown: CompleteReview): CompleteReview => ({
      ...shown,
      origin: { kind: "fresh", saving },
    });
    const run = runRef.current;
    if (run?.previous?.review === finished) run.previous = settle(run.previous);
    update(({ review: shown }) =>
      shown.status === "complete" && shown.review === finished
        ? { review: settle(shown) }
        : {},
    );
  }

  async function start() {
    if (!library || !found || !review || runRef.current) return;
    const { game: savedGame, parsed: game } = found;
    const previous = review.status === "complete" ? review : null;
    const controller = new AbortController();
    const isCurrent = () => runRef.current?.controller === controller;
    let loading: number | null = null;
    const onLoading = (share: number) => {
      const percent = share < 1 ? Math.floor(share * 100) : null;
      // Reports come far more often than there is something new to show.
      if (!isCurrent() || percent === loading) return;
      loading = percent;
      update(({ review: shown }) =>
        shown.status === "running"
          ? { review: { ...shown, loading: percent } }
          : {},
      );
    };
    let analyzer: EngineAnalyzer;
    try {
      analyzer = analyzerFactory({ onLoading });
    } catch (error) {
      endWithout(previous, {
        status: "failed",
        message: describeFailure(error),
      });
      return;
    }
    const run: Run = { controller, analyzer, previous };
    runRef.current = run;
    const showProgress = (progress: GameAnalysisProgress) =>
      update(() => ({
        review: { status: "running", progress, loading: null },
      }));
    showProgress({
      phase: "analysis",
      completedPositions: 0,
      totalPositions: game.positions.length,
    });

    let finished: WholeGameReview;
    try {
      finished = await reviewRunner({
        game,
        analyzer,
        signal: controller.signal,
        onProgress: (progress) => {
          if (isCurrent()) showProgress(progress);
        },
      });
      if (!isCurrent()) return;
      if (!reviewMatchesGame(finished, game)) {
        throw new Error("The completed review does not match the loaded game.");
      }
    } catch (error) {
      if (!isCurrent()) return;
      runRef.current = null;
      analyzer.dispose();
      endWithout(run.previous, {
        status: "failed",
        message: describeFailure(error),
      });
      return;
    }
    runRef.current = null;
    analyzer.dispose();

    update(() => ({
      review: {
        status: "complete",
        review: finished,
        origin: { kind: "fresh", saving: null },
        interruption: null,
      },
    }));
    const saving = await library
      .saveReview({ game: savedGame, parsed: game, review: finished })
      .catch((): SavingResult => ({ status: "not-saved", reason: "failed" }));
    noteSaving(finished, saving);
  }

  function cancel() {
    const run = stopRun();
    if (run) endWithout(run.previous, { status: "cancelled" });
  }

  return {
    opened: current?.opened ?? null,
    state: current?.review ?? { status: "checking" as const },
    practice: current?.practice ?? NO_PRACTICE,
    start,
    cancel,
  };
}
