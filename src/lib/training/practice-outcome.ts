/** How the player last finished one practice position. */
export const PRACTICE_STATUSES = [
  /** Found a good move on the first try, without help. */
  "solved",
  /** Found one after a wrong try or a hint. */
  "assisted",
  "revealed",
  "skipped",
  /** A deeper check no longer considers the game move a mistake. */
  "disputed",
] as const;
export type PracticeStatus = (typeof PRACTICE_STATUSES)[number];

export interface PracticeOutcome {
  status: PracticeStatus;
  /** Answers given, including the one that solved it. */
  attempts: number;
}

/** Latest outcome per game ply. */
export type PracticeOutcomes = Readonly<Record<string, PracticeOutcome>>;

/** The latest outcomes win, but passing a position over says nothing new. */
export function mergeOutcomes(
  known: PracticeOutcomes,
  latest: PracticeOutcomes,
): Record<string, PracticeOutcome> {
  const merged = { ...known };
  for (const [ply, outcome] of Object.entries(latest)) {
    const passedOver = outcome.status === "skipped" && outcome.attempts === 0;
    if (!passedOver || !merged[ply]) merged[ply] = outcome;
  }
  return merged;
}

/** What is left to do about a position. Withdrawn ones no longer count. */
export type PracticeState = "open" | "solved" | "withdrawn";

export function practiceStateOf(
  outcomes: PracticeOutcomes | undefined,
  ply: number,
): PracticeState {
  switch (outcomes?.[ply]?.status) {
    case "solved":
    case "assisted":
      return "solved";
    case "disputed":
      return "withdrawn";
    default:
      return "open";
  }
}
