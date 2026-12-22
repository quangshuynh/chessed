import { memo, useEffect, useRef } from "react";

import type { ParsedMove, ParsedReviewGame } from "@/lib/chess/types";
import type { WholeGameReview } from "@/lib/review/game-review";

import { groupMovesIntoFullMoves } from "./full-move-rows";
import styles from "./move-list.module.css";
import { moveLabel, type MoveLabel } from "./review-format";

const MoveCell = memo(function MoveCell({
  move,
  labelKey,
  labelText,
  selected,
  onSelect,
}: {
  move: ParsedMove;
  labelKey?: MoveLabel["key"];
  labelText?: string;
  selected: boolean;
  onSelect: (ply: number) => void;
}) {
  const side = move.color === "w" ? "White" : "Black";
  return (
    <button
      type="button"
      className={styles.move}
      onClick={() => onSelect(move.ply)}
      aria-current={selected ? "step" : undefined}
      aria-label={`${side} move ${move.san}${labelText ? `, ${labelText}` : ""}`}
      data-ply={move.ply}
    >
      <span className={styles.san}>{move.san}</span>
      {labelText && (
        <span className={styles.label} data-label={labelKey}>
          {labelText}
        </span>
      )}
    </button>
  );
});

/**
 * Scrolls the list as far as it takes to show a move below the column names.
 * `scrollIntoView` would scroll the page as well, and the board out of sight.
 */
function reveal(list: HTMLElement, move: Element): void {
  const view = list.getBoundingClientRect();
  const { bottom, top } = move.getBoundingClientRect();
  const names = list.firstElementChild?.getBoundingClientRect().height ?? 0;
  const above = top - (view.top + names);
  const distance = above < 0 ? above : Math.max(0, bottom - view.bottom);
  if (distance === 0) return;
  const reducedMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  list.scrollBy({ top: distance, behavior: reducedMotion ? "auto" : "smooth" });
}

export function MoveList({
  game,
  review,
  currentPly,
  onSelect,
  describedBy,
}: {
  game: ParsedReviewGame;
  review: WholeGameReview | null;
  currentPly: number;
  /** Must be stable; only the cells that change are drawn again. */
  onSelect: (ply: number) => void;
  describedBy: string;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = viewportRef.current;
    // Before the first move, the start of the game is what matters.
    const move = list?.querySelector(`[data-ply="${currentPly || 1}"]`);
    if (list && move) reveal(list, move);
  }, [currentPly]);

  function cell(move: ParsedMove | undefined) {
    if (!move) return <span className={styles.empty} aria-hidden="true" />;
    const reviewed = review?.moves[move.ply - 1];
    const label = reviewed ? moveLabel(reviewed) : null;
    return (
      <MoveCell
        move={move}
        labelKey={label?.key}
        labelText={label?.text}
        selected={currentPly === move.ply}
        onSelect={onSelect}
      />
    );
  }

  return (
    <div
      className={styles.list}
      ref={viewportRef}
      role="grid"
      aria-label="Move history"
      aria-describedby={describedBy}
    >
      <div className={styles.heading} role="row">
        <span role="columnheader">
          <span className="visually-hidden">Move</span>
        </span>
        <span role="columnheader">White</span>
        <span role="columnheader">Black</span>
      </div>
      {groupMovesIntoFullMoves(game.moves, game.startingFen).map((row) => (
        <div className={styles.row} role="row" key={row.moveNumber}>
          <span
            className={styles.number}
            role="rowheader"
            aria-label={`Move ${row.moveNumber}`}
          >
            {row.moveNumber}.
          </span>
          <span role="gridcell">{cell(row.white)}</span>
          <span role="gridcell">{cell(row.black)}</span>
        </div>
      ))}
    </div>
  );
}
