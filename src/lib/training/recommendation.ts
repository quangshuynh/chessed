import { formatGraphPositionLabel } from "@/lib/review/evaluation-graph";
import { groupByTheme, type MistakeTheme } from "@/lib/review/game-summary";

import type { PracticePosition } from "./practice-positions";

/** Reads after "2 of them …" and in a list of what a player's mistakes did. */
export const THEME_PHRASES: Record<MistakeTheme, string> = {
  "allowed-mate": "allowed a forced mate",
  "missed-mate": "missed a forced mate",
  "lost-material": "lost material",
  "missed-material": "missed a win of material",
  "missed-forcing-line": "missed a stronger forcing line",
  "gave-ground": "gave ground",
};

function sharedTheme(positions: readonly PracticePosition[]): string | null {
  const common = groupByTheme(positions.map(({ move }) => move)).find(
    ({ plies, theme }) => plies.length > 1 && theme !== "gave-ground",
  );
  if (!common) return null;
  const count = common.plies.length;
  const which =
    count < positions.length
      ? `${count} of them`
      : count === 2
        ? "Both"
        : `All ${count}`;
  return `${which} ${THEME_PHRASES[common.theme]}.`;
}

/** Where to start, and what the positions have in common if anything does. */
export function recommendPractice(
  positions: readonly PracticePosition[],
  playerName: string,
): string {
  if (positions.length === 0) {
    return `${playerName} made no mistakes here that call for practice.`;
  }
  const { move } = positions.reduce((worst, position) =>
    position.outcomeCost > worst.outcomeCost ? position : worst,
  );
  const label = formatGraphPositionLabel(
    move.moveNumber,
    move.player,
    move.san,
  );
  if (positions.length === 1) {
    return `${playerName} has one position worth another look: ${label}.`;
  }
  const theme = sharedTheme(positions);
  return `${playerName} has ${positions.length} positions worth another look. The costliest was ${label}.${theme ? ` ${theme}` : ""}`;
}
