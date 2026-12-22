import Link from "next/link";
import { Fragment, useState, type ReactNode, type Ref } from "react";

import { GameRibbon } from "@/components/game-ribbon";
import { describeClock, describeResult } from "@/components/game-text";
import { formatDay } from "@/components/format";
import { PracticeLink } from "@/components/practice/practice-link";
import { practiceMarks } from "@/components/practice/practice-marks";
import { formatAccuracy } from "@/components/review/review-format";
import type { LibraryEntry } from "@/lib/library/game-library";
import {
  currentSummary,
  practicePlies,
  practiceProgress,
  reviewStatus,
  type PracticeScope,
} from "@/lib/library/library-query";
import { practiceSides } from "@/lib/library/practice-agenda";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

import styles from "./game-list.module.css";

const SIDES: readonly PlayerColor[] = ["white", "black"];

export const gameName = (game: Pick<SavedGame, "white" | "black">) =>
  `${game.white.name} vs ${game.black.name}`;

/** What stands between the reader and this game's review, if anything. */
function reviewNote(game: SavedGame): string | null {
  switch (reviewStatus(game)) {
    case "none":
      return "Not analyzed yet";
    case "outdated":
      return "Made with an earlier engine setup. Analyze it again.";
    case "evicted":
      return "Engine data removed to save space. Analyze it again to open the review.";
    case "reviewed":
      return null;
  }
}

/**
 * Saved games as rows, which arrange themselves by the width they are given.
 * Only as many as are quick to show appear at once.
 */
export function GameList({
  label,
  entries,
  size,
  columnNames = false,
  listRef,
  children: renderRow,
}: {
  label: string;
  entries: readonly LibraryEntry[];
  size: number;
  /** Shows the names of the columns where the rows have any. */
  columnNames?: boolean;
  listRef?: Ref<HTMLUListElement>;
  children: (entry: LibraryEntry) => ReactNode;
}) {
  const [shown, setShown] = useState(size);
  const rows = entries.slice(0, shown);
  const more = Math.min(entries.length - rows.length, size);
  return (
    <div className={styles.games}>
      {columnNames && (
        <div className={`${styles.row} ${styles.header}`} aria-hidden="true">
          <span className={styles.players}>
            <span>Players</span>
            <span>Accuracy</span>
          </span>
          <span className={styles.facts}>Result</span>
          <span className={styles.review}>Evaluation</span>
          <span className={styles.practice}>Practice</span>
        </div>
      )}
      <ul ref={listRef} aria-label={label}>
        {rows.map(renderRow)}
      </ul>
      {more > 0 && (
        <button
          type="button"
          className="button"
          onClick={() => setShown((count) => count + size)}
        >
          Show {more} more
        </button>
      )}
    </div>
  );
}

/** One saved game, readable at a glance and open with one click anywhere. */
export function GameRow({
  entry,
  side,
  scope,
  controls,
}: {
  entry: LibraryEntry;
  /** Whose game it is to the reader, or null when nobody can say. */
  side: PlayerColor | null;
  scope: PracticeScope;
  controls?: ReactNode;
}) {
  const { game, home, practice } = entry;
  const summary = currentSummary(game);
  const note = reviewNote(game);
  const sides = practiceSides({ playerColor: side });
  const progress = (color: PlayerColor) =>
    practiceProgress(entry, color, scope) ?? {
      total: 0,
      solved: 0,
      remaining: 0,
    };
  const facts = [
    describeClock(game),
    formatDay(game.playedOn),
    home === "tab" ? "this tab only" : null,
  ].filter((fact) => fact !== null);

  return (
    <li className={styles.row} data-game-id={game.id}>
      <Link
        href={`/review/${encodeURIComponent(game.id)}`}
        className={styles.cover}
        aria-label={gameName(game)}
      />
      <div className={styles.players}>
        {SIDES.map((color) => (
          <Fragment key={color}>
            <p
              className={styles.player}
              data-color={color}
              data-own={color === side}
            >
              <span className="visually-hidden">
                {color === "white" ? "White:" : "Black:"}{" "}
              </span>
              <span className={styles.name}>{game[color].name}</span>{" "}
              {game[color].rating !== null && (
                <small>{game[color].rating}</small>
              )}
            </p>
            {summary && (
              <p className={styles.accuracy}>
                <span className="visually-hidden">accuracy </span>
                {formatAccuracy(summary[color].accuracy)}
              </p>
            )}
          </Fragment>
        ))}
      </div>
      <p className={styles.facts}>
        <strong>{describeResult(game, side)}</strong> {facts.join(", ")}
      </p>
      <div className={styles.review}>
        {summary && (
          <GameRibbon
            trace={summary.evaluationTrace}
            marks={sides.flatMap((color) =>
              practiceMarks(
                practicePlies(game, color, scope) ?? [],
                practice[color]?.outcomes,
              ),
            )}
          />
        )}
        {note && <p>{note}</p>}
      </div>
      {summary && (
        <div className={styles.practice}>
          {sides.map((color) => (
            <PracticeLink
              key={color}
              game={game}
              side={color}
              progress={progress(color)}
              className="text-link"
            />
          ))}
          {sides.every((color) => progress(color).total === 0) && (
            <p>No mistakes to practice</p>
          )}
        </div>
      )}
      {controls && <div className={styles.controls}>{controls}</div>}
    </li>
  );
}
