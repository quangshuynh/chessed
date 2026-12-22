import type { PracticeOutcome, PracticeStatus } from "./practice-outcome";
import type { AttemptJudgement } from "./judge-attempt";
import type { PracticePosition } from "./practice-positions";

export type PracticeStep =
  | "attempting"
  | "checking"
  /** A verdict is on the board; without a result, more tries are welcome. */
  | "answered"
  | "revealed"
  | "finished";

export interface PracticeSession {
  positions: readonly PracticePosition[];
  index: number;
  step: PracticeStep;
  /** Answers at this position that were judged and fell short. */
  wrongAttempts: number;
  hinted: boolean;
  attemptUci: string | null;
  judgement: AttemptJudgement | null;
  /** One per position; null until the player is done with it. */
  results: readonly (PracticeOutcome | null)[];
}

export type PracticeAction =
  | { type: "attempt"; uci: string }
  | { type: "judged"; index: number; uci: string; judgement: AttemptJudgement }
  /** A deeper look at the position found nothing worth solving. */
  | { type: "withdrawn"; index: number; judgement: AttemptJudgement }
  /** Takes an answer back before its verdict arrives. */
  | { type: "take-back" }
  | { type: "retry" }
  | { type: "hint" }
  | { type: "reveal" }
  | { type: "skip" }
  | { type: "next" };

export interface PracticeSummary {
  total: number;
  solved: number;
  assisted: number;
  revealed: number;
  skipped: number;
  disputed: number;
  unsolvedPlies: number[];
}

const UNTOUCHED = {
  step: "attempting",
  wrongAttempts: 0,
  hinted: false,
  attemptUci: null,
  judgement: null,
} as const;

export function startPractice(
  positions: readonly PracticePosition[],
): PracticeSession {
  return {
    ...UNTOUCHED,
    positions,
    index: 0,
    step: positions.length > 0 ? "attempting" : "finished",
    results: positions.map(() => null),
  };
}

function withResult(
  session: PracticeSession,
  result: PracticeOutcome,
): PracticeSession {
  return {
    ...session,
    results: session.results.map((known, index) =>
      index === session.index ? result : known,
    ),
  };
}

function advance(session: PracticeSession): PracticeSession {
  const index = session.index + 1;
  return index < session.positions.length
    ? { ...session, ...UNTOUCHED, index }
    : { ...session, ...UNTOUCHED, step: "finished" };
}

function applyJudgement(
  session: PracticeSession,
  judgement: AttemptJudgement,
): PracticeSession {
  const answered: PracticeSession = { ...session, step: "answered", judgement };
  const { wrongAttempts } = session;
  switch (judgement.verdict) {
    case "solved":
      return withResult(answered, {
        status: wrongAttempts === 0 && !session.hinted ? "solved" : "assisted",
        attempts: wrongAttempts + 1,
      });
    case "disputed":
      return withResult(answered, {
        status: "disputed",
        attempts: wrongAttempts,
      });
    case "inconclusive":
      return answered;
    case "improved":
    case "repeated":
    case "rejected":
      return { ...answered, wrongAttempts: wrongAttempts + 1 };
  }
}

/** Every rule of a practice session. Actions that do not apply do nothing. */
export function practiceReducer(
  session: PracticeSession,
  action: PracticeAction,
): PracticeSession {
  if (session.step === "finished") return session;
  const done = session.results[session.index] !== null;
  switch (action.type) {
    case "attempt":
      return done || session.step === "checking"
        ? session
        : {
            ...session,
            step: "checking",
            attemptUci: action.uci,
            judgement: null,
          };
    case "judged":
      return session.step === "checking" &&
        action.index === session.index &&
        action.uci === session.attemptUci
        ? applyJudgement(session, action.judgement)
        : session;
    case "withdrawn":
      return done || action.index !== session.index
        ? session
        : applyJudgement({ ...session, attemptUci: null }, action.judgement);
    case "take-back":
      return session.step === "checking"
        ? { ...session, step: "attempting", attemptUci: null }
        : session;
    case "retry":
      return done || session.step !== "answered"
        ? session
        : {
            ...session,
            step: "attempting",
            attemptUci: null,
            judgement: null,
          };
    case "hint":
      return session.step === "attempting"
        ? { ...session, hinted: true }
        : session;
    case "reveal":
      return done
        ? session
        : withResult(
            {
              ...session,
              step: "revealed",
              // An answer still being checked no longer matters.
              ...(session.step === "checking" && { attemptUci: null }),
            },
            { status: "revealed", attempts: session.wrongAttempts },
          );
    case "skip":
      return done
        ? session
        : advance(
            withResult(session, {
              status: "skipped",
              attempts: session.wrongAttempts,
            }),
          );
    case "next":
      return done ? advance(session) : session;
  }
}

export function summarizePractice(session: PracticeSession): PracticeSummary {
  const count = (status: PracticeStatus) =>
    session.results.filter((result) => result?.status === status).length;
  return {
    total: session.positions.length,
    solved: count("solved"),
    assisted: count("assisted"),
    revealed: count("revealed"),
    skipped: count("skipped"),
    disputed: count("disputed"),
    unsolvedPlies: session.positions
      .filter((_, index) => {
        const status = session.results[index]?.status;
        return status === "revealed" || status === "skipped";
      })
      .map(({ move }) => move.ply),
  };
}

/** What to remember, keyed by game ply. */
export function sessionOutcomes(
  session: PracticeSession,
): Record<string, PracticeOutcome> {
  return Object.fromEntries(
    session.results.flatMap((result, index) =>
      result ? [[session.positions[index].move.ply, result]] : [],
    ),
  );
}
