import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import type { PlayerColor } from "@/lib/review/move-quality";
import { nextPracticePlies } from "@/lib/training/practice-positions";

import type { LibraryEntry } from "./game-library";
import {
  practicePlies,
  practiceProgress,
  type PracticeScope,
} from "./library-query";
import type { SavedGame } from "./saved-game";

/** One player's mistakes in one game, and the move to carry on with. */
export interface PracticeTask {
  entry: LibraryEntry;
  side: PlayerColor;
  ply: number;
}

export interface PracticeAgenda {
  /** Games with mistakes left to solve, most recently opened first. */
  waiting: LibraryEntry[];
  /** Games in which every mistake has been solved. */
  solved: LibraryEntry[];
  /** Mistakes left to solve over all games. */
  remaining: number;
  next: PracticeTask | null;
}

/** The reader's own side, or both when nobody can say which one that is. */
export function practiceSides(
  game: Pick<SavedGame, "playerColor">,
): readonly PlayerColor[] {
  return game.playerColor ? [game.playerColor] : ["white", "black"];
}

export function practiceAgenda(
  entries: readonly LibraryEntry[],
  scope: PracticeScope,
): PracticeAgenda {
  const waiting: LibraryEntry[] = [];
  const solved: LibraryEntry[] = [];
  let remaining = 0;
  let next: PracticeTask | null = null;
  const recentFirst = [...entries].sort((left, right) =>
    right.game.lastOpenedAt.localeCompare(left.game.lastOpenedAt),
  );
  for (const entry of recentFirst) {
    const tasks = practiceSides(entry.game).map((side) => ({
      side,
      progress: practiceProgress(entry, side, scope),
    }));
    const left = tasks.filter(({ progress }) => progress?.remaining);
    if (left.length > 0) {
      const [{ side }] = left;
      next ??= {
        entry,
        side,
        ply: nextPracticePlies(
          practicePlies(entry.game, side, scope) ?? [],
          entry.practice[side]?.outcomes,
        )[0],
      };
      waiting.push(entry);
      for (const { progress } of left) remaining += progress?.remaining ?? 0;
    } else if (tasks.some(({ progress }) => progress?.solved)) {
      solved.push(entry);
    }
  }
  return { waiting, solved, remaining, next };
}

/** What was on the board before the mistake, or null if the game is damaged. */
export function taskPosition({ entry, ply }: PracticeTask): {
  fen: string;
  lastMove: { from: string; to: string } | null;
} | null {
  try {
    const { moves, positions } = parsePgnToReviewGame(entry.game.pgn);
    if (ply > moves.length) return null;
    const previous = moves.at(ply - 2);
    return {
      fen: positions[ply - 1],
      lastMove:
        ply > 1 && previous ? { from: previous.from, to: previous.to } : null,
    };
  } catch {
    return null;
  }
}
