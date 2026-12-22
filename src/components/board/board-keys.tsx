import { useMemo, useRef, useState, type KeyboardEvent } from "react";

import { positionStatus, type BoardMove } from "@/lib/chess/board-moves";
import { describeSquares } from "@/lib/chess/describe-position";
import type { PlayerColor } from "@/lib/review/move-quality";

import styles from "./board.module.css";

const FILES = "abcdefgh";

/** Squares as they appear, from the top left. */
function squaresInOrder(orientation: PlayerColor): string[] {
  const squares = Array.from(
    { length: 64 },
    (_, index) => `${FILES[index % 8]}${8 - Math.floor(index / 8)}`,
  );
  return orientation === "white" ? squares : squares.reverse();
}

const STEPS: Record<string, { rows: number; columns: number }> = {
  ArrowUp: { rows: -1, columns: 0 },
  ArrowDown: { rows: 1, columns: 0 },
  ArrowLeft: { rows: 0, columns: -1 },
  ArrowRight: { rows: 0, columns: 1 },
};

/** Where the keyboard enters the playable board inside, if there is one. */
export function boardEntry(container: HTMLElement | null): HTMLElement | null {
  return (
    container?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]') ??
    null
  );
}

interface SquaresProps {
  fen: string;
  orientation: PlayerColor;
  selected: string | null;
  targets: readonly BoardMove[];
  onActivate: (square: string) => void;
  onCancel: () => void;
}

/**
 * Lays an invisible grid over the board so it can be played and read without
 * a pointer. The whole grid is one tab stop; arrows move between squares.
 */
export function BoardKeys({
  playable,
  ...squares
}: SquaresProps & { playable: boolean }) {
  // Kept while the board takes no moves, so the keyboard comes back to it.
  const [visited, setVisited] = useState<string | null>(null);
  return playable ? (
    <Squares {...squares} visited={visited} onVisit={setVisited} />
  ) : null;
}

function Squares({
  fen,
  orientation,
  visited,
  selected,
  targets,
  onVisit,
  onActivate,
  onCancel,
}: SquaresProps & {
  visited: string | null;
  onVisit: (square: string) => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const squares = useMemo(() => squaresInOrder(orientation), [orientation]);
  const labels = useMemo(() => describeSquares(fen), [fen]);
  const home = useMemo(() => {
    const king = positionStatus(fen)?.turn === "black" ? "black" : "white";
    return (
      squares.find((square) => labels.get(square)?.endsWith(`${king} king`)) ??
      squares[0]
    );
  }, [fen, labels, squares]);
  const current = visited ?? home;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape" && selected) {
      event.preventDefault();
      onCancel();
      return;
    }
    const step = STEPS[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const index = squares.indexOf(current);
    const row = Math.floor(index / 8) + step.rows;
    const column = (index % 8) + step.columns;
    if (row < 0 || row > 7 || column < 0 || column > 7) return;
    gridRef.current
      ?.querySelectorAll<HTMLElement>('[role="gridcell"]')
      [row * 8 + column].focus();
  }

  return (
    <div
      ref={gridRef}
      className={styles.keys}
      role="grid"
      aria-label="Chess board. Move between squares with the arrow keys, then press Enter on a piece and on its destination."
      onKeyDown={handleKeyDown}
    >
      {Array.from({ length: 8 }, (_, row) => (
        <div key={row} role="row" className={styles.keysRow}>
          {squares.slice(row * 8, row * 8 + 8).map((square) => (
            <button
              key={square}
              type="button"
              role="gridcell"
              tabIndex={square === current ? 0 : -1}
              aria-selected={square === selected}
              aria-label={`${labels.get(square)}${
                targets.some(({ to }) => to === square) ? ", possible move" : ""
              }`}
              onFocus={() => onVisit(square)}
              onClick={() => onActivate(square)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
