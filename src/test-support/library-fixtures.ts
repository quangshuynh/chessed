import { parsePgnToReviewGame } from "@/lib/chess/pgn";
import { analysisCacheKey } from "@/lib/library/analysis-profile";
import type { LibraryEntry } from "@/lib/library/game-library";
import { REVIEW_SUMMARY_VERSION } from "@/lib/library/saved-analysis";
import { createSavedGame, type SavedGame } from "@/lib/library/saved-game";
import { mergePractice } from "@/lib/library/saved-practice";
import type { PracticeStatus } from "@/lib/training/practice-outcome";

const NOW = "2026-10-04T12:00:00.000Z";

/** A saved game as the library lists it, reviewed and practised as told. */
export function libraryEntry(input: {
  white: string;
  black: string;
  result?: string;
  date?: string;
  timeControl?: string;
  game?: Partial<SavedGame>;
  /** Accuracy and practice plies for White and Black. */
  reviewed?: [number, number[], number, number[]];
  solved?: Record<number, PracticeStatus>;
}): LibraryEntry {
  const pgn = `[White "${input.white}"]
[Black "${input.black}"]
[Date "${input.date ?? "2026.10.04"}"]
[TimeControl "${input.timeControl ?? "600"}"]

1. e4 e5 ${input.result ?? "1-0"}`;
  const base = createSavedGame({
    payload: { source: "manual-pgn", pgn, createdAt: NOW },
    game: parsePgnToReviewGame(pgn),
    now: NOW,
  });
  const player = (accuracy: number, mistakes: number[]) => ({
    accuracy,
    inaccuracies: 0,
    mistakes: 0,
    blunders: 0,
    misses: 0,
    practicePlies: { mistakes, withInaccuracies: [...mistakes, 9] },
  });
  const game: SavedGame = {
    ...base,
    review: input.reviewed
      ? {
          analysisKey: analysisCacheKey(base.contentKey),
          completedAt: NOW,
          evidenceBytes: 100,
          summaryVersion: REVIEW_SUMMARY_VERSION,
          evaluationTrace: [0, 2, 1],
          white: player(input.reviewed[0], input.reviewed[1]),
          black: player(input.reviewed[2], input.reviewed[3]),
        }
      : null,
    ...input.game,
  };
  return {
    game,
    home: "device",
    practice: {
      white: input.solved
        ? mergePractice({
            saved: null,
            gameId: game.id,
            side: "white",
            now: NOW,
            outcomes: Object.fromEntries(
              Object.entries(input.solved).map(([ply, status]) => [
                ply,
                { status, attempts: 1 },
              ]),
            ),
          })
        : null,
      black: null,
    },
  };
}
