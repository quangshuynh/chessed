import { PracticeLink } from "@/components/practice/practice-link";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

import type { PracticeOffer } from "./game-summary";
import styles from "./review-status.module.css";
import {
  describeOrigin,
  describeTabOnlyGame,
  describeUnusable,
} from "./saving-notes";
import type { FoundGame, GameReviewState } from "./use-game-review";

const KEPT_NOTE = "This is still the saved review.";

function statusText(
  state: GameReviewState,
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
      return "Stockfish is analyzing this game in your browser.";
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
  onAnalyze,
  onCancel,
}: {
  found: FoundGame;
  state: GameReviewState;
  /** Null until a review is on screen, and `summaryId` with it. */
  offer: PracticeOffer | null;
  summaryId?: string;
  onAnalyze: () => void;
  onCancel: () => void;
}) {
  const tabReason = found.home === "tab" ? found.tabReason : null;
  const text = statusText(state, tabReason);
  const failure = failureText(state);
  return (
    <div className={styles.status}>
      {offer && <PracticeOffers game={found.game} offer={offer} />}
      <div className={styles.line}>
        <div role="status" data-state={state.status} className={styles.message}>
          {text && <p>{text}</p>}
        </div>
        {offer && summaryId && (
          <a href={`#${summaryId}`} className="text-link">
            Game summary
          </a>
        )}
      </div>
      {failure && (
        <p className="notice" data-tone="error" role="alert">
          {failure}
        </p>
      )}
      {state.status === "running" && (
        <div className={styles.progress}>
          <progress
            aria-label={`Analyzing ${state.progress.completedPositions} of ${state.progress.totalPositions} steps`}
            value={state.progress.completedPositions}
            max={Math.max(state.progress.totalPositions, 1)}
          />
          <p>
            Analyzing {state.progress.completedPositions} /{" "}
            {state.progress.totalPositions} steps
          </p>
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
