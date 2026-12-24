import type { PlayerColor } from "@/lib/review/move-quality";
import { TRAINING_METHODOLOGY_VERSION } from "@/lib/training/policy";
import {
  mergeOutcomes,
  PRACTICE_STATUSES,
  type PracticeOutcome,
  type PracticeOutcomes,
} from "@/lib/training/practice-outcome";

export interface SavedPractice {
  key: string;
  gameId: string;
  side: PlayerColor;
  methodology: string;
  /** Latest outcome per game ply. */
  outcomes: Record<string, PracticeOutcome>;
  practicedAt: string;
}

export function practiceKey(gameId: string, side: PlayerColor): string {
  return `${gameId}:${side}`;
}

export function mergePractice(input: {
  saved: SavedPractice | null;
  gameId: string;
  side: PlayerColor;
  outcomes: PracticeOutcomes;
  now: string;
}): SavedPractice {
  return {
    key: practiceKey(input.gameId, input.side),
    gameId: input.gameId,
    side: input.side,
    methodology: TRAINING_METHODOLOGY_VERSION,
    outcomes: mergeOutcomes(input.saved?.outcomes ?? {}, input.outcomes),
    practicedAt: input.now,
  };
}

function isOutcome(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const { attempts, status } = value as Partial<PracticeOutcome>;
  return (
    PRACTICE_STATUSES.some((known) => known === status) &&
    Number.isInteger(attempts) &&
    Number(attempts) >= 0
  );
}

/** One unreadable result costs that result, not the progress around it. */
export function parseSavedPractice(value: unknown): SavedPractice | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Partial<SavedPractice>;
  const valid =
    typeof record.gameId === "string" &&
    (record.side === "white" || record.side === "black") &&
    record.key === practiceKey(record.gameId, record.side) &&
    typeof record.practicedAt === "string" &&
    Number.isFinite(Date.parse(record.practicedAt)) &&
    typeof record.outcomes === "object" &&
    record.outcomes !== null;
  if (!valid) return null;
  const outcomes = Object.entries((record as SavedPractice).outcomes);
  return {
    ...(record as SavedPractice),
    outcomes: Object.fromEntries(
      outcomes.filter(([, outcome]) => isOutcome(outcome)),
    ),
  };
}
