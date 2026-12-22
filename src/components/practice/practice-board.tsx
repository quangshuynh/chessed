import { Board, type BoardProps } from "@/components/board/board";
import { PlayerIdentity } from "@/components/review/player-identity";
import workspace from "@/components/workspace.module.css";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

const OPPOSITE: Record<PlayerColor, PlayerColor> = {
  white: "black",
  black: "white",
};

/** The board between its two players. Accuracy has no place while practising. */
export function PracticeBoard({
  game,
  ...board
}: Omit<BoardProps, "id"> & { game: Pick<SavedGame, PlayerColor> }) {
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
        <Board id="practice-board" {...board} />
      </div>
      {player(orientation, "bottom")}
    </div>
  );
}
