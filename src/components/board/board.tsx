"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Chessboard } from "react-chessboard";

import { useFocusHandover } from "@/components/use-focus-handover";
import { usePrefersReducedMotion } from "@/components/use-reduced-motion";
import {
  legalMovesBySquare,
  positionStatus,
  type BoardMove,
} from "@/lib/chess/board-moves";
import { describePosition } from "@/lib/chess/describe-position";
import type { PlayerColor } from "@/lib/review/move-quality";

import { boardEntry, BoardKeys } from "./board-keys";
import styles from "./board.module.css";
import { PromotionChooser } from "./promotion-chooser";

const ARROW_COLORS = {
  best: "#5f9d6d",
  game: "#c9583f",
  attempt: "#4f8fb3",
} as const;

export interface BoardArrow {
  from: string;
  to: string;
  tone: keyof typeof ARROW_COLORS;
}

export interface BoardProps {
  /** Unique on the page and usable as a CSS identifier. */
  id: string;
  fen: string;
  orientation: PlayerColor;
  lastMove?: { from: string; to: string } | null;
  arrows?: readonly BoardArrow[];
  /** A square to point out, such as the piece a hint is about. */
  highlight?: string | null;
  /** Makes the board playable. Only ever called with a legal move. */
  onMove?: (move: BoardMove) => void;
}

const NO_MOVES: ReadonlyMap<string, readonly BoardMove[]> = new Map();

function markSquares(input: {
  lastMove: BoardProps["lastMove"];
  check: string | null;
  highlight: string | null | undefined;
  selected: string | null;
  targets: readonly BoardMove[];
}): Record<string, CSSProperties> {
  const marks: Record<string, CSSProperties> = {};
  const add = (square: string, style: CSSProperties) => {
    marks[square] = { ...marks[square], ...style };
  };
  if (input.lastMove) {
    const { from, to } = input.lastMove;
    for (const square of [from, to]) {
      add(square, { backgroundColor: "var(--board-last-move)" });
    }
  }
  if (input.check) {
    add(input.check, { backgroundImage: "var(--board-check)" });
  }
  if (input.highlight) {
    add(input.highlight, {
      boxShadow: "inset 0 0 0 0.25rem var(--board-hint)",
    });
  }
  if (input.selected) {
    add(input.selected, { backgroundColor: "var(--board-selected)" });
  }
  for (const { captures, to } of input.targets) {
    add(to, {
      backgroundImage: captures
        ? "var(--board-capture-target)"
        : "var(--board-move-target)",
    });
  }
  return marks;
}

/**
 * Every board in Chessed. Without `onMove` it only shows a position and stays
 * out of the tab order. With it, moves can be dragged, clicked, tapped, or
 * entered from the keyboard, and only legal ones are reported.
 */
export function Board({
  id,
  fen,
  orientation,
  lastMove,
  arrows,
  highlight,
  onMove,
}: BoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  // From the promotion choice, or once the board takes moves again.
  const handover = useFocusHandover(() => boardEntry(boardRef.current));
  const reducedMotion = usePrefersReducedMotion();
  const interactive = onMove !== undefined;
  const moves = useMemo(
    () => (interactive ? legalMovesBySquare(fen) : NO_MOVES),
    [fen, interactive],
  );
  const status = useMemo(() => positionStatus(fen), [fen]);
  // Both belong to one position, so a new position simply outdates them.
  const [selection, setSelection] = useState({ fen, square: "" });
  const [promotion, setPromotion] = useState<{
    fen: string;
    options: readonly BoardMove[];
  } | null>(null);
  const selected =
    interactive && selection.fen === fen && moves.has(selection.square)
      ? selection.square
      : null;
  const targets = useMemo(
    () => (selected ? (moves.get(selected) ?? []) : []),
    [moves, selected],
  );
  const pendingPromotion =
    interactive && promotion?.fen === fen ? promotion.options : null;

  // The board library makes every piece focusable, even on a board that takes
  // no input. `BoardKeys` offers one orderly tab stop instead.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const removeTabStops = () => {
      for (const element of surface.querySelectorAll("[tabindex]")) {
        element.removeAttribute("tabindex");
      }
    };
    removeTabStops();
    const observer = new MutationObserver(removeTabStops);
    observer.observe(surface, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const select = (square: string | null) =>
    setSelection({ fen, square: square ?? "" });

  function playTo(from: string, to: string): boolean {
    const options = moves.get(from)?.filter((move) => move.to === to) ?? [];
    if (options.length === 0) return false;
    select(null);
    if (options.length > 1) {
      setPromotion({ fen, options });
      return false;
    }
    onMove?.(options[0]);
    return true;
  }

  function activate(square: string): void {
    if (selected && playTo(selected, square)) return;
    if (selected && targets.some(({ to }) => to === square)) return;
    select(square !== selected && moves.has(square) ? square : null);
  }

  return (
    <div
      ref={boardRef}
      className={styles.board}
      data-interactive={interactive || undefined}
      data-turn={status?.turn}
      {...handover}
    >
      <div ref={surfaceRef} aria-hidden="true">
        <Chessboard
          options={{
            id,
            position: fen,
            boardOrientation: orientation,
            boardStyle: { width: "100%", borderRadius: "0.3rem" },
            lightSquareStyle: { backgroundColor: "var(--board-light)" },
            darkSquareStyle: { backgroundColor: "var(--board-dark)" },
            lightSquareNotationStyle: { color: "var(--board-dark)" },
            darkSquareNotationStyle: { color: "var(--board-light)" },
            dropSquareStyle: {
              boxShadow: "inset 0 0 0 0.25rem var(--board-drop)",
            },
            squareStyles: markSquares({
              lastMove,
              check: status?.check ?? null,
              highlight,
              selected,
              targets,
            }),
            arrows: arrows?.map(({ from, to, tone }) => ({
              startSquare: from,
              endSquare: to,
              color: ARROW_COLORS[tone],
            })),
            showAnimations: !reducedMotion,
            animationDurationInMs: 180,
            allowDragging: interactive,
            dragActivationDistance: 4,
            canDragPiece: ({ square }) => square !== null && moves.has(square),
            onPieceDrag: ({ square }) => select(square),
            onPieceDrop: ({ sourceSquare, targetSquare }) =>
              targetSquare !== null && playTo(sourceSquare, targetSquare),
            onSquareClick: interactive
              ? ({ square }) => activate(square)
              : undefined,
          }}
        />
      </div>
      <BoardKeys
        playable={interactive}
        fen={fen}
        orientation={orientation}
        selected={selected}
        targets={targets}
        onActivate={activate}
        onCancel={() => select(null)}
      />
      {!interactive && (
        <p className="visually-hidden">{describePosition(fen)}</p>
      )}
      {pendingPromotion && (
        <PromotionChooser
          options={pendingPromotion}
          orientation={orientation}
          onChoose={(move) => {
            setPromotion(null);
            onMove?.(move);
          }}
          onCancel={() => setPromotion(null)}
        />
      )}
    </div>
  );
}
