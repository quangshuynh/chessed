import Link from "next/link";

import { PlayerIdentity } from "@/components/review/player-identity";
import workspace from "@/components/workspace.module.css";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

import { Board, type BoardProps } from "./board";
import styles from "./board.module.css";

const OPPOSITE: Record<PlayerColor, PlayerColor> = {
  white: "black",
  black: "white",
};

type MatchBoardProps = BoardProps & { game: Pick<SavedGame, PlayerColor> };

/** A board between the two players, as if sitting down at their game. */
export function MatchBoard({ game, ...board }: MatchBoardProps) {
  const { orientation } = board;
  const player = (color: PlayerColor, boardSide: "top" | "bottom") => (
    <PlayerIdentity
      color={color}
      name={game[color].name}
      rating={game[color].rating}
      boardSide={boardSide}
    />
  );
  return (
    <div className={workspace.stack} data-board-stack>
      {player(OPPOSITE[orientation], "top")}
      <div data-board-orientation={orientation}>
        <Board {...board} />
      </div>
      {player(orientation, "bottom")}
    </div>
  );
}

/**
 * A still board that opens something when clicked, for whoever reaches for a
 * piece. A link in words always says the same, so only pointers get this one.
 */
export function LinkedBoard({
  href,
  ...board
}: MatchBoardProps & { href: string }) {
  return (
    <div className={styles.linked}>
      <MatchBoard {...board} />
      <Link href={href} aria-hidden="true" tabIndex={-1} />
    </div>
  );
}
