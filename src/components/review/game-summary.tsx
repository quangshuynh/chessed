import { useId, type ReactNode } from "react";

import { plural } from "@/components/format";
import { PracticeLink } from "@/components/practice/practice-link";
import type { PracticeProgress } from "@/lib/library/library-query";
import type { SavedGame } from "@/lib/library/saved-game";
import { formatGraphPositionLabel } from "@/lib/review/evaluation-graph";
import { formatEvaluation } from "@/lib/review/format-evaluation";
import type { WholeGameReview } from "@/lib/review/game-review";
import {
  describeEvidence,
  describeKeyMoment,
  type GameSummary,
  type KeyMoment,
  type PlayerSummary,
} from "@/lib/review/game-summary";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { PracticePosition } from "@/lib/training/practice-positions";
import {
  recommendPractice,
  THEME_PHRASES,
} from "@/lib/training/recommendation";

import styles from "./game-summary.module.css";
import { formatAccuracy, formatTerminalReason } from "./review-format";

const SIDES: readonly PlayerColor[] = ["white", "black"];
const COLOR_NAMES: Record<PlayerColor, string> = {
  white: "White",
  black: "Black",
};

export type PracticeOffer = Record<
  PlayerColor,
  { positions: readonly PracticePosition[]; progress: PracticeProgress }
>;

function swing({ move }: KeyMoment): string {
  const before = move.evaluationBefore
    ? formatEvaluation(move.evaluationBefore)
    : "?";
  const after = move.evaluationAfter
    ? formatEvaluation(move.evaluationAfter)
    : move.terminalOutcome
      ? formatTerminalReason(move.terminalOutcome.reason).toLowerCase()
      : "?";
  return `${before} to ${after}`;
}

function describeCounts(player: PlayerSummary): string {
  const counts = [
    [player.blunders, "blunder", "blunders"],
    [player.mistakes, "mistake", "mistakes"],
    [player.misses, "miss", "misses"],
    [player.inaccuracies, "inaccuracy", "inaccuracies"],
  ] as const;
  const made = counts
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => plural(count, one, many));
  if (made.length === 0) return "No mistakes or inaccuracies.";
  return `${made.join(", ")}.`;
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function PlayerReport({
  game,
  side,
  review,
  summary,
  offer,
  onSelect,
}: {
  game: SavedGame;
  side: PlayerColor;
  review: WholeGameReview;
  summary: PlayerSummary;
  offer: PracticeOffer[PlayerColor];
  onSelect: (ply: number) => void;
}) {
  const headingId = useId();
  const { name } = game[side];
  const accuracy = formatAccuracy(review.accuracy[side].value);
  return (
    <section className={styles.player} aria-labelledby={headingId}>
      <h4 id={headingId}>
        {name}{" "}
        {name !== COLOR_NAMES[side] && <span>played {COLOR_NAMES[side]}</span>}
      </h4>
      <p>
        {accuracy ? `${accuracy} accuracy. ` : ""}
        {describeCounts(summary)}
      </p>
      {summary.themes.length > 0 && (
        <ul className={styles.themes}>
          {summary.themes.map(({ plies, theme }) => (
            <li key={theme}>
              {sentenceCase(THEME_PHRASES[theme])}:{" "}
              {plies.map((ply) => {
                const move = review.moves[ply - 1];
                return (
                  <button
                    key={ply}
                    type="button"
                    className="text-link"
                    onClick={() => onSelect(ply)}
                  >
                    {formatGraphPositionLabel(
                      move.moveNumber,
                      move.player,
                      move.san,
                    )}
                  </button>
                );
              })}
            </li>
          ))}
        </ul>
      )}
      <p>{recommendPractice(offer.positions, name)}</p>
      <PracticeLink
        game={game}
        side={side}
        progress={offer.progress}
        className="button button-small"
      />
    </section>
  );
}

/** The finished game as a whole: what turned it, who erred, what to do next. */
export function GameSummaryView({
  id,
  game,
  review,
  summary,
  offer,
  onSelect,
  children,
}: {
  id: string;
  game: SavedGame;
  review: WholeGameReview;
  summary: GameSummary;
  offer: PracticeOffer;
  /** Shows the position after this ply. */
  onSelect: (ply: number) => void;
  /** Actions on the review itself. */
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={styles.summary}
      aria-labelledby={`${id}-heading`}
      tabIndex={-1}
    >
      <h2 id={`${id}-heading`}>Game summary</h2>
      <div className={styles.columns}>
        <section className={styles.moments} aria-labelledby={`${id}-moments`}>
          <h3 id={`${id}-moments`}>Key moments</h3>
          {summary.moments.length > 0 ? (
            <ol>
              {summary.moments.map((moment) => (
                <li key={moment.move.ply}>
                  <button
                    type="button"
                    onClick={() => onSelect(moment.move.ply)}
                  >
                    <strong>
                      <span
                        className={styles.mark}
                        data-decisive={moment.decisive || undefined}
                        aria-hidden="true"
                      />
                      {moment.label}
                    </strong>
                    <span className={styles.swing}>{swing(moment)}</span>
                    <span>{describeKeyMoment(moment)}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p>No single move changed this game by much.</p>
          )}
        </section>
        <section aria-labelledby={`${id}-players`}>
          <h3 id={`${id}-players`}>Players</h3>
          {SIDES.map((side) => (
            <PlayerReport
              key={side}
              game={game}
              side={side}
              review={review}
              summary={summary.players[side]}
              offer={offer[side]}
              onSelect={onSelect}
            />
          ))}
        </section>
        <section className={styles.about} aria-labelledby={`${id}-about`}>
          <h3 id={`${id}-about`}>About this review</h3>
          {describeEvidence(review).map((statement) => (
            <p key={statement}>{statement}</p>
          ))}
          <p>
            Chessed Accuracy measures how consistently a player&apos;s moves
            preserved the objective quality of their position. It is not a
            rating or win probability.
          </p>
          {children}
        </section>
      </div>
    </section>
  );
}
