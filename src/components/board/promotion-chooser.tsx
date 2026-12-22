import { useEffect, useRef, type CSSProperties } from "react";
import { defaultPieces } from "react-chessboard";

import type { BoardMove, PromotionPiece } from "@/lib/chess/board-moves";
import type { PlayerColor } from "@/lib/review/move-quality";

import styles from "./board.module.css";

const CHOICES: readonly [PromotionPiece, string][] = [
  ["q", "Queen"],
  ["n", "Knight"],
  ["r", "Rook"],
  ["b", "Bishop"],
];

/** Offers the promotion pieces on the squares next to the promoting pawn. */
export function PromotionChooser({
  options,
  orientation,
  onChoose,
  onCancel,
}: {
  options: readonly BoardMove[];
  orientation: PlayerColor;
  onChoose: (move: BoardMove) => void;
  onCancel: () => void;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);
  const { to } = options[0];
  const color = to[1] === "8" ? "white" : "black";
  const file = "abcdefgh".indexOf(to[0]);

  useEffect(() => firstRef.current?.focus(), []);

  return (
    <div className={styles.promotionScrim} onClick={onCancel}>
      <div
        className={styles.promotion}
        role="dialog"
        aria-modal="true"
        aria-label="Promote to"
        data-edge={color === orientation ? "top" : "bottom"}
        style={
          {
            "--file": orientation === "white" ? file : 7 - file,
          } as CSSProperties
        }
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }}
      >
        {CHOICES.map(([piece, name], index) => {
          const move = options.find(({ promotion }) => promotion === piece);
          const Piece =
            defaultPieces[
              `${color === "white" ? "w" : "b"}${piece.toUpperCase()}`
            ];
          return (
            move && (
              <button
                key={piece}
                ref={index === 0 ? firstRef : undefined}
                type="button"
                aria-label={name}
                title={name}
                onClick={() => onChoose(move)}
              >
                <Piece />
              </button>
            )
          );
        })}
      </div>
    </div>
  );
}
