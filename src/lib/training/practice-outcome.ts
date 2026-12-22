/** How the player last finished one practice position. */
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
  /** Answers given, including the one that solved it. */
  attempts: number;
}
