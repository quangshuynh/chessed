import Link from "next/link";

import type { PracticeProgress } from "@/lib/library/library-query";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

export function practiceHref(gameId: string, side: PlayerColor): string {
  return `/practice/${encodeURIComponent(gameId)}?side=${side}`;
}

/** Whose mistakes they are, told from the reader's side of the board. */
export function practiceOwner(
  game: Pick<SavedGame, "playerColor">,
  side: PlayerColor,
): string {
  if (game.playerColor === side) return "your";
  return side === "white" ? "White's" : "Black's";
}

export function practiceTitle(
  game: Pick<SavedGame, "white" | "black" | "playerColor">,
  side: PlayerColor,
): string {
  const owner = game.playerColor === side ? "Your" : `${game[side].name}'s`;
  const opponent = game[side === "white" ? "black" : "white"].name;
  return `${owner} mistakes against ${opponent}`;
}

export function practiceLabel(
  progress: PracticeProgress,
  owner: string,
): string | null {
  const { remaining, solved, total } = progress;
  if (total === 0) return null;
  const all = total === 1 ? "mistake" : `${total} mistakes`;
  if (solved === 0) return `Practice ${owner} ${all}`;
  if (remaining === 0) return `Practice ${owner} ${all} again`;
  return `Practice ${owner} ${remaining} remaining ${
    remaining === 1 ? "mistake" : "mistakes"
  }`;
}

/** Renders nothing for a player without mistakes to practise. */
export function PracticeLink({
  game,
  side,
  progress,
  className = "button",
}: {
  game: Pick<SavedGame, "id" | "playerColor">;
  side: PlayerColor;
  progress: PracticeProgress;
  className?: string;
}) {
  const label = practiceLabel(progress, practiceOwner(game, side));
  return label ? (
    <Link href={practiceHref(game.id, side)} className={className}>
      {label}
    </Link>
  ) : null;
}
