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
    if (currentPly === 0) return;
    const viewport = viewportRef.current;
    const selected = viewport?.querySelector<HTMLElement>(
      `[data-ply="${currentPly}"]`,
    );
    if (!viewport || !selected) return;
    const visible = viewport.getBoundingClientRect();
    const bounds = selected.getBoundingClientRect();
    if (bounds.top >= visible.top && bounds.bottom <= visible.bottom) return;
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    selected.scrollIntoView({
      block: "nearest",
      behavior: reducedMotion ? "auto" : "smooth",
    });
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
