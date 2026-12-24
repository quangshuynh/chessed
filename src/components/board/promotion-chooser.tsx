import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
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

const FORWARD = ["ArrowDown", "ArrowRight"];
const BACKWARD = ["ArrowUp", "ArrowLeft"];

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
  const chooserRef = useRef<HTMLDivElement>(null);
  const { to } = options[0];
  const color = to[1] === "8" ? "white" : "black";
  const file = "abcdefgh".indexOf(to[0]);

  useEffect(() => chooserRef.current?.querySelector("button")?.focus(), []);

  /** Nothing else can be reached from here until the piece is chosen. */
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const { altKey, ctrlKey, key, metaKey, shiftKey } = event;
    if (altKey || ctrlKey || metaKey) return;
    const back = BACKWARD.includes(key) || (key === "Tab" && shiftKey);
    if (key === "Escape") {
      onCancel();
    } else if (back || key === "Tab" || FORWARD.includes(key)) {
      const pieces = [...event.currentTarget.querySelectorAll("button")];
      const index = pieces.findIndex((piece) => piece === event.target);
      pieces.at((index + (back ? -1 : 1)) % pieces.length)?.focus();
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <div className={styles.promotionScrim} onClick={onCancel}>
      <div
        ref={chooserRef}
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
        onKeyDown={handleKeyDown}
      >
        {CHOICES.map(([piece, name]) => {
          const move = options.find(({ promotion }) => promotion === piece);
          const Piece =
            defaultPieces[
              `${color === "white" ? "w" : "b"}${piece.toUpperCase()}`
            ];
          return (
            move && (
              <button
                key={piece}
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
