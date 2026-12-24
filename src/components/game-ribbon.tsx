import { EVALUATION_TRACE_BOUND } from "@/lib/review/evaluation-graph";

import styles from "./game-ribbon.module.css";

const WIDTH = 100;
const HEIGHT = 20;

export interface RibbonMark {
  /** The marked move; the mark sits at the position before it. */
  ply: number;
  state: "open" | "solved" | "current";
}

const x = (index: number, last: number) =>
  Number(((index / last) * WIDTH).toFixed(3));
const y = (value: number) =>
  Number(((HEIGHT / 2) * (1 - value / EVALUATION_TRACE_BOUND)).toFixed(3));

/** White's share of the ribbon, one closed path per unbroken stretch. */
export function traceAreas(trace: readonly (number | null)[]): string[] {
  const last = trace.length - 1;
  const areas: string[] = [];
  let run: string[] = [];
  let start = 0;
  const close = (end: number) => {
    if (run.length > 1) {
      areas.push(
        `M${x(start, last)} ${HEIGHT} ${run.join(" ")} L${x(end, last)} ${HEIGHT} Z`,
      );
    }
    run = [];
  };
  trace.forEach((value, index) => {
    if (value === null) {
      close(index - 1);
      return;
    }
    if (run.length === 0) start = index;
    run.push(`L${x(index, last)} ${y(value)}`);
  });
  close(last);
  return areas;
}

/**
 * A whole game at a glance: maple where White is better, ebony where Black is,
 * with the moves worth practising marked underneath. It repeats what the text
 * around it says, so assistive technology skips it.
 */
export function GameRibbon({
  trace,
  marks = [],
}: {
  trace: readonly (number | null)[];
  marks?: readonly RibbonMark[];
}) {
  const last = Math.max(trace.length - 1, 1);
  return (
    <div className={styles.ribbon} aria-hidden="true">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        focusable="false"
      >
        {traceAreas(trace).map((area) => (
          <path key={area} d={area} />
        ))}
        <line x1={0} y1={HEIGHT / 2} x2={WIDTH} y2={HEIGHT / 2} />
      </svg>
      <div className={styles.marks}>
        {marks.map(({ ply, state }) => (
          <span
            key={ply}
            data-mark={state}
            style={{ left: `${x(ply - 1, last)}%` }}
          />
        ))}
      </div>
    </div>
  );
}
