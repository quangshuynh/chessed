import { describeTimeControl } from "@/lib/chess/time-control";
import type { SavedGame } from "@/lib/library/saved-game";
import type { PlayerColor } from "@/lib/review/move-quality";

import { formatDay } from "./format";

/** Says who won, or how it went for one side when that side is known. */
export function describeResult(
  game: Pick<SavedGame, "result">,
  side: PlayerColor | null,
): string {
  if (game.result === "*") return "No result";
  if (game.result === "1/2-1/2") return "Draw";
  const winner: PlayerColor = game.result === "1-0" ? "white" : "black";
  if (side) return winner === side ? "Won" : "Lost";
  return winner === "white" ? "White won" : "Black won";
}

export function describeClock(
  game: Pick<SavedGame, "timeClass" | "timeControl">,
): string | null {
  const control = describeTimeControl(game.timeControl);
  if (!game.timeClass) return control;
  const name = game.timeClass.charAt(0).toUpperCase() + game.timeClass.slice(1);
  return control ? `${name} ${control}` : name;
}

/** The facts worth knowing about a game, leaving out whatever is unknown. */
export function gameFacts(game: SavedGame, locale?: string): string {
  return [
    game.customStart ? "Custom starting position" : null,
    describeClock(game),
    formatDay(game.playedOn, locale),
    describeResult(game, null),
  ]
    .filter((fact) => fact !== null)
    .join(", ");
}

export function externalLinkLabel(url: string): string {
  const { hostname } = new URL(url);
  const isSite = (domain: string) =>
    hostname === domain || hostname.endsWith(`.${domain}`);
  if (isSite("chess.com")) return "View on Chess.com";
  return isSite("lichess.org") ? "View on Lichess" : "View original game";
}
