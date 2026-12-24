import type { ReactNode } from "react";

import type { PlayerColor } from "@/lib/review/move-quality";

import styles from "./board-controls.module.css";

/** The row under a board, which makes do with whatever width the board has. */
export function BoardControls({ children }: { children: ReactNode }) {
  return <div className={styles.controls}>{children}</div>;
}

function StepButton({
  word,
  arrow,
  shortcut,
  disabled,
  describedBy,
  onClick,
}: {
  word: string;
  arrow: string;
  shortcut: string;
  disabled: boolean;
  describedBy?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`button ${styles.step}`}
      onClick={onClick}
      // Still focusable, so a keyboard user keeps their place at either end.
      aria-disabled={disabled}
      aria-keyshortcuts={shortcut}
      aria-describedby={describedBy}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={arrow} />
      </svg>
      <span>{word}</span>
    </button>
  );
}

/** Walks through moves, with the place among them in between. */
export function StepControls({
  place,
  atStart,
  atEnd,
  describedBy,
  onStep,
}: {
  place: string;
  atStart: boolean;
  atEnd: boolean;
  describedBy?: string;
  onStep: (offset: -1 | 1) => void;
}) {
  return (
    <>
      <StepButton
        word="Previous"
        arrow="M15 5l-7 7 7 7"
        shortcut="ArrowLeft"
        disabled={atStart}
        describedBy={describedBy}
        onClick={() => onStep(-1)}
      />
      <p className={styles.place}>{place}</p>
      <StepButton
        word="Next"
        arrow="M9 5l7 7-7 7"
        shortcut="ArrowRight"
        disabled={atEnd}
        describedBy={describedBy}
        onClick={() => onStep(1)}
      />
    </>
  );
}

export function FlipButton({
  orientation,
  flipped,
  onFlip,
}: {
  orientation: PlayerColor;
  flipped: boolean;
  onFlip: () => void;
}) {
  return (
    <button
      type="button"
      className={`button button-quiet ${styles.flip}`}
      aria-label={`Flip board. Current orientation: ${orientation}`}
      aria-pressed={flipped}
      onClick={onFlip}
    >
      <span>
        Flip<span className={styles.wide}> board</span>
      </span>
    </button>
  );
}
