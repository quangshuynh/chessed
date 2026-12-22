import type { PlayerColor } from "@/lib/review/move-quality";
import { TRAINING_METHODOLOGY_VERSION } from "@/lib/training/policy";

export const PRACTICE_RECORD_VERSION = 1;

/** How the user last finished one practice position. */
export const PRACTICE_STATUSES = [
  /** Found a good move on the first try, without help. */
  "solved",
  /** Found one after a wrong try or a hint. */
  "assisted",
  "revealed",
  "skipped",
] as const;
export type PracticeStatus = (typeof PRACTICE_STATUSES)[number];

export interface PracticeOutcome {
  status: PracticeStatus;
  attempts: number;
}

export interface SavedPractice {
  recordVersion: typeof PRACTICE_RECORD_VERSION;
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
  outcomes: Readonly<Record<string, PracticeOutcome>>;
  now: string;
}): SavedPractice {
  return {
    recordVersion: PRACTICE_RECORD_VERSION,
    key: practiceKey(input.gameId, input.side),
    gameId: input.gameId,
    side: input.side,
    methodology: TRAINING_METHODOLOGY_VERSION,
    outcomes: { ...input.saved?.outcomes, ...input.outcomes },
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

export function parseSavedPractice(value: unknown): SavedPractice | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Partial<SavedPractice>;
  const valid =
    record.recordVersion === PRACTICE_RECORD_VERSION &&
    typeof record.gameId === "string" &&
    (record.side === "white" || record.side === "black") &&
    record.key === practiceKey(record.gameId, record.side) &&
    typeof record.practicedAt === "string" &&
    Number.isFinite(Date.parse(record.practicedAt)) &&
    typeof record.outcomes === "object" &&
    record.outcomes !== null &&
    Object.values(record.outcomes).every(isOutcome);
  return valid ? (record as SavedPractice) : null;
}
