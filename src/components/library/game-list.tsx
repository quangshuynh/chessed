import Link from "next/link";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { GameRibbon } from "@/components/game-ribbon";
import { describeClock, describeResult } from "@/components/game-text";
import { formatDay } from "@/components/format";
import { PracticeLink } from "@/components/practice/practice-link";
import { practiceMarks } from "@/components/practice/practice-marks";
import { formatAccuracy } from "@/components/review/review-format";
import { useFocusHandover } from "@/components/use-focus-handover";
import type { LibraryEntry } from "@/lib/library/game-library";
import {
  currentSummary,
  practicePlies,
  practiceProgress,
  reviewStatus,
  type PracticeScope,
} from "@/lib/library/library-query";
import { practiceSides } from "@/lib/library/practice-agenda";
import type {
  ImportPreview,
  SavedGame,
  SavedReviewSummary,
} from "@/lib/library/saved-game";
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

/** What opens the game in a row, or in the last one if there are fewer. */
export function gameOpener(
  list: HTMLUListElement | null,
  index: number,
): HTMLElement | null {
  const row = list?.children[Math.min(index, list.children.length - 1)];
  return row?.querySelector<HTMLElement>("a, button") ?? null;
}

/**
 * Games as rows, which arrange themselves by the width they are given. Only as
 * many as are quick to show appear at once.
 */
export function GameList<Entry>({
  label,
  entries,
  size,
  columnNames = false,
  listRef,
  children: renderRow,
}: {
  label: string;
  entries: readonly Entry[];
  size: number;
  /** Shows the names of the columns where the rows have any. */
  columnNames?: boolean;
  listRef?: RefObject<HTMLUListElement | null>;
  children: (entry: Entry, index: number) => ReactNode;
}) {
  const [shown, setShown] = useState(size);
  const rows = entries.slice(0, shown);
  const more = Math.min(entries.length - rows.length, size);
  const ownRef = useRef<HTMLUListElement>(null);
  const ulRef = listRef ?? ownRef;

  /** The row with the focus, whose place the next one takes if it goes. */
  const placeRef = useRef(0);
  const handover = useFocusHandover(() =>
    gameOpener(ulRef.current, placeRef.current),
  );
  function keepPlace(event: FocusEvent<HTMLUListElement>) {
    placeRef.current = [...event.currentTarget.children].findIndex((row) =>
      row.contains(event.target),
    );
    handover.onFocus(event);
  }

  // Reading goes on with the first game that was not there before.
  const [continueAt, setContinueAt] = useState<number | null>(null);
  useEffect(() => {
    if (continueAt === null) return;
    gameOpener(ulRef.current, continueAt)?.focus({ preventScroll: true });
  }, [continueAt, ulRef]);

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
      <ul ref={ulRef} aria-label={label} {...handover} onFocus={keepPlace}>
        {rows.map(renderRow)}
      </ul>
      {more > 0 && (
        <button
          type="button"
          className="button"
          onClick={() => {
            setShown(shown + size);
            setContinueAt(shown);
          }}
        >
          Show {more} more
        </button>
      )}
    </div>
  );
}

/** What has to happen before a row's review can open, and how that went. */
export interface RowOpening {
  open: () => void;
  /** The reader is pointing at this game, by pointer or keyboard. */
  point: () => void;
  state: "opening" | { problem: string } | null;
}

/** What every row has: both players, how the game went, and a way in. */
function Row({
  id,
  game,
  side,
  summary,
  home,
  opening,
  children,
}: {
  id?: string;
  game: ImportPreview;
  side: PlayerColor | null;
  summary: SavedReviewSummary | null;
  home?: LibraryEntry["home"];
  opening?: RowOpening;
  children?: ReactNode;
}) {
  const facts = [
    describeClock(game),
    formatDay(game.playedOn),
    home === "tab" ? "this tab only" : null,
  ].filter((fact) => fact !== null);

  return (
    <li
      className={styles.row}
      data-game-id={id}
      onPointerEnter={opening?.point}
      onFocus={opening?.point}
    >
      {opening ? (
        <button
          type="button"
          className={styles.cover}
          aria-label={gameName(game)}
          onClick={opening.open}
        />
      ) : (
        <Link
          href={`/review/${encodeURIComponent(id ?? "")}`}
          className={styles.cover}
          aria-label={gameName(game)}
        />
      )}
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
      {children}
      {opening?.state && (
        <p
          className={styles.opening}
          role={opening.state === "opening" ? "status" : "alert"}
        >
          {opening.state === "opening" ? "Opening…" : opening.state.problem}
        </p>
      )}
    </li>
  );
}

/** A game that has been found but not saved. Opening it brings it in. */
export function FoundGameRow({
  game,
  opening,
}: {
  game: ImportPreview;
  opening: RowOpening;
}) {
  return (
    <Row game={game} side={game.playerColor} summary={null} opening={opening} />
  );
}

/** One saved game, readable at a glance and open with one click anywhere. */
export function GameRow({
  entry,
  side,
  scope,
  controls,
  opening,
}: {
  entry: LibraryEntry;
  /** Whose game it is to the reader, or null when nobody can say. */
  side: PlayerColor | null;
  scope: PracticeScope;
  controls?: ReactNode;
  /** For a saved game that was found again, and has news to bring in. */
  opening?: RowOpening;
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

  return (
    <Row
      id={game.id}
      game={game}
      side={side}
      summary={summary}
      home={home}
      opening={opening}
    >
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
    </Row>
  );
}
