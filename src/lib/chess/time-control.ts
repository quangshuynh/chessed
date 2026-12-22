export const TIME_CLASSES = [
  "bullet",
  "blitz",
  "rapid",
  "classical",
  "correspondence",
] as const;

export type TimeClass = (typeof TIME_CLASSES)[number];

const SECONDS_PER_DAY = 86_400;
/** Conventional game length used to compare controls with increments. */
const ESTIMATED_MOVES = 40;

/** Class names published by game sites, mapped to Chessed's five classes. */
const PUBLISHED_CLASSES: Readonly<Record<string, TimeClass>> = {
  bullet: "bullet",
  blitz: "blitz",
  rapid: "rapid",
  classical: "classical",
  daily: "correspondence",
  correspondence: "correspondence",
};

interface Period {
  moves: number | null;
  seconds: number;
  increment: number;
}

/** Parses a PGN TimeControl value such as `600+5` or `40/7200:3600`. */
function parsePeriods(timeControl: string | null | undefined): Period[] | null {
  if (!timeControl) return null;
  const periods = timeControl.split(":").map((part): Period | null => {
    const match = /^(?:(\d+)\/)?(\d+)(?:\+(\d+))?$/.exec(part.trim());
    if (!match) return null;
    return {
      moves: match[1] ? Number(match[1]) : null,
      seconds: Number(match[2]),
      increment: match[3] ? Number(match[3]) : 0,
    };
  });
  const known = periods.filter((period) => period !== null);
  return known.length === periods.length &&
    known.some((period) => period.seconds + period.increment > 0)
    ? known
    : null;
}

function daysPerMove(periods: readonly Period[]): number | null {
  const [first] = periods;
  return periods.length === 1 &&
    first.moves === 1 &&
    first.seconds >= SECONDS_PER_DAY
    ? first.seconds / SECONDS_PER_DAY
    : null;
}

/**
 * Classifies by base time plus forty increments: under 3 minutes is bullet,
 * under 10 blitz, under 60 rapid, anything longer classical. A class published
 * by the game's own site wins, so Chessed never contradicts it.
 */
export function timeClassOf(input: {
  timeControl?: string | null;
  timeClass?: string | null;
}): TimeClass | null {
  const published = PUBLISHED_CLASSES[input.timeClass?.toLowerCase() ?? ""];
  if (published) return published;
  const periods = parsePeriods(input.timeControl);
  if (!periods) return null;
  if (daysPerMove(periods) !== null) return "correspondence";
  const minutes =
    periods.reduce(
      (total, period) =>
        total + period.seconds + ESTIMATED_MOVES * period.increment,
      0,
    ) / 60;
  if (minutes < 3) return "bullet";
  if (minutes < 10) return "blitz";
  return minutes < 60 ? "rapid" : "classical";
}

function clock(seconds: number): string {
  const rest = seconds % 60;
  const minutes = Math.floor(seconds / 60);
  return rest === 0
    ? String(minutes)
    : `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** Short wording for people: `10 min`, `3+2`, or `3 days per move`. */
export function describeTimeControl(
  timeControl: string | null | undefined,
): string | null {
  const periods = parsePeriods(timeControl);
  if (!periods || !timeControl) return null;
  const days = daysPerMove(periods);
  if (days !== null) return `${days} ${days === 1 ? "day" : "days"} per move`;
  const [first] = periods;
  if (periods.length > 1 || first.moves !== null) return timeControl.trim();
  if (first.increment > 0) return `${clock(first.seconds)}+${first.increment}`;
  if (first.seconds < 60) return `${first.seconds} sec`;
  return first.seconds % 60 === 0
    ? `${first.seconds / 60} min`
    : clock(first.seconds);
}
