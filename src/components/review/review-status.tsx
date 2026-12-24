import type { RefObject } from "react";

import { PracticeLink } from "@/components/practice/practice-link";
import { useOverdue } from "@/components/use-overdue";
import type { GameAnalysisProgress } from "@/lib/analysis/game";
import type { FoundGame } from "@/lib/library/open-game";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

import type { PracticeOffer } from "./game-summary";
import styles from "./review-status.module.css";
import {
  describeOrigin,
  describeTabOnlyGame,
  describeUnusable,
} from "./saving-notes";
import type { GameReviewState } from "./use-game-review";

const KEPT_NOTE = "This is still the saved review.";
/** Most loads are over before a message about them could be read. */
const LOADING_NOTICED_AFTER_MS = 350;

function statusText(
  state: GameReviewState,
  loading: number | null,
  tabReason: Parameters<typeof describeOrigin>[1],
): string | null {
  switch (state.status) {
    case "checking":
      return "Looking for a saved review…";
    case "idle":
      return state.unusable
        ? describeUnusable(state.unusable)
        : "Engine review has not been run.";
    case "running":
      return loading === null
        ? "Stockfish is analyzing this game in your browser."
        : "Stockfish is loading into your browser. The analysis follows right after.";
    case "cancelled":
      return "Analysis was cancelled. No partial review was kept.";
    case "failed":
      return null;
    case "complete":
      if (state.interruption?.status === "failed") return null;
      return state.interruption
        ? `The new analysis was cancelled. ${KEPT_NOTE}`
        : describeOrigin(state.origin, tabReason);
  }
}

function failureText(state: GameReviewState): string | null {
  if (state.status === "failed") return state.message;
  return state.status === "complete" && state.interruption?.status === "failed"
    ? `${state.interruption.message} ${KEPT_NOTE}`
    : null;
}

function RunProgress({
  loading,
  progress: { completedPositions, totalPositions },
}: {
  loading: number | null;
  progress: GameAnalysisProgress;
}) {
  return loading === null ? (
    <>
      <progress
        aria-label={`Analyzing ${completedPositions} of ${totalPositions} steps`}
        value={completedPositions}
        max={Math.max(totalPositions, 1)}
      />
      <p>
        Analyzing {completedPositions} / {totalPositions} steps
      </p>
    </>
  ) : (
    <>
      <progress aria-label="Loading Stockfish" value={loading} max={100} />
      <p>Loading Stockfish, {loading}%</p>
    </>
  );
}

function PracticeOffers({
  game,
  offer,
}: {
  game: SavedGame;
  offer: PracticeOffer;
}) {
  const own = game.playerColor;
  const sides: readonly PlayerColor[] = own ? [own] : ["white", "black"];
  const nothing = sides.every((side) => offer[side].progress.total === 0);
  return (
    <div className={styles.actions}>
      {sides.map((side) => (
        <PracticeLink
          key={side}
          game={game}
          side={side}
          progress={offer[side].progress}
          className={
            offer[side].progress.remaining > 0
              ? "button button-primary"
              : "button"
          }
        />
      ))}
      {nothing && (
        <p>
          {own
            ? "You made no mistakes here that call for practice."
            : "Neither player made mistakes that call for practice."}
        </p>
      )}
    </div>
  );
}

/** Where the review stands, and the one thing to do about it. */
export function ReviewStatus({
  found,
  state,
  offer,
  summaryId,
  messageRef,
  onAnalyze,
  onCancel,
}: {
  found: FoundGame;
  state: GameReviewState;
  /** Whichever element says how the analysis is going, or how it went. */
  messageRef: RefObject<HTMLDivElement | null>;
  /** Null until a review is on screen, and `summaryId` with it. */
  offer: PracticeOffer | null;
  summaryId?: string;
  onAnalyze: () => void;
  onCancel: () => void;
}) {
  const tabReason = found.home === "tab" ? found.tabReason : null;
  const loading = state.status === "running" ? state.loading : null;
  const loadingIsSlow = useOverdue(loading !== null, LOADING_NOTICED_AFTER_MS);
  const shownLoading = loadingIsSlow ? loading : null;
  const text = statusText(state, shownLoading, tabReason);
  const failure = failureText(state);
  return (
    <div className={styles.status}>
      {offer && <PracticeOffers game={found.game} offer={offer} />}
      <div className={styles.line}>
        <div
          ref={failure ? undefined : messageRef}
          role="status"
          tabIndex={-1}
          data-state={state.status}
          className={styles.message}
        >
          {text && <p>{text}</p>}
        </div>
        {offer && summaryId && (
          <a href={`#${summaryId}`} className="text-link">
            Game summary
          </a>
        )}
      </div>
      {failure && (
        <div
          ref={messageRef}
          className="notice"
          data-tone="error"
          role="alert"
          tabIndex={-1}
        >
          <p>{failure}</p>
        </div>
      )}
      {state.status === "running" && (
        <div className={styles.progress}>
          <RunProgress loading={shownLoading} progress={state.progress} />
          <button type="button" className="button" onClick={onCancel}>
            Cancel analysis
          </button>
        </div>
      )}
      {(state.status === "idle" ||
        state.status === "cancelled" ||
        state.status === "failed") && (
        <>
          <button
            type="button"
            className="button button-primary"
            onClick={onAnalyze}
          >
            {state.status === "idle" ? "Analyze Game" : "Analyze Again"}
          </button>
          {tabReason && (
            <p className={styles.note}>{describeTabOnlyGame(tabReason)}</p>
          )}
        </>
      )}
    </div>
  );
}
