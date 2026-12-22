import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { formatTerminalReason } from "@/components/review/review-format";
import { useFocusHandover } from "@/components/use-focus-handover";
import { playLine } from "@/lib/chess/line";
import { uciMoveToSan } from "@/lib/chess/notation";
import { terminalStateOf } from "@/lib/chess/terminal";
import { formatEvaluation } from "@/lib/review/format-evaluation";
import type { Exploration, LineId } from "@/lib/training/exploration";
import { explorationFen, explorationMoves } from "@/lib/training/exploration";
import type { ExploredEvaluation } from "@/lib/training/practice-engine";
import type { PracticeLine } from "@/lib/training/practice-lines";

import styles from "./practice.module.css";

const LINE_NAMES: Record<LineId, string> = {
  attempt: "Your move",
  best: "Engine's choice",
  game: "In the game",
  own: "Your line",
};

type Evaluate = (
  fen: string,
  signal: AbortSignal,
) => Promise<ExploredEvaluation>;

/** Asks the engine about one position, and only when told to. */
function PositionCheck({
  fen,
  earlierPositions,
  evaluate,
}: {
  fen: string;
  earlierPositions: readonly string[];
  evaluate: Evaluate;
}) {
  const [answer, setAnswer] = useState<
    "waiting" | "failed" | ExploredEvaluation | null
  >(null);
  const controllerRef = useRef<AbortController | null>(null);
  const ending = terminalStateOf(fen, earlierPositions);

  useEffect(() => () => controllerRef.current?.abort(), []);

  if (ending) {
    return (
      <p tabIndex={-1}>
        {formatTerminalReason(ending.reason)}. The line ends here.
      </p>
    );
  }

  async function ask() {
    if (answer === "waiting") return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setAnswer("waiting");
    const next = await evaluate(fen, controller.signal).catch(
      () => "failed" as const,
    );
    if (!controller.signal.aborted) setAnswer(next);
  }

  const known = answer !== null && typeof answer === "object" ? answer : null;
  const reply = known?.lineUci[0] && uciMoveToSan(fen, known.lineUci[0]);
  return (
    <>
      {!known && (
        <button
          type="button"
          className="button button-small"
          onClick={() => void ask()}
          aria-disabled={answer === "waiting"}
        >
          {answer === "waiting" ? "Evaluating…" : "Evaluate position"}
        </button>
      )}
      <p tabIndex={-1} aria-live="polite">
        {known && (
          <>
            <strong>{formatEvaluation(known.evaluation)}</strong> at depth{" "}
            {known.depth}
            {reply && `, expecting ${reply}`}
          </>
        )}
        {answer === "failed" && "The engine is not available right now."}
      </p>
    </>
  );
}

/** Every line worth comparing, and whatever the player adds to them. */
export function LineExplorer({
  exploration,
  lines,
  earlierPositions,
  reviewHref,
  evaluate,
  onShow,
}: {
  exploration: Exploration;
  lines: readonly PracticeLine[];
  /** Game positions up to and including the one practiced. */
  earlierPositions: readonly string[];
  reviewHref: string;
  evaluate: Evaluate;
  onShow: (line: LineId, index: number) => void;
}) {
  const headingId = useId();
  const checkRef = useRef<HTMLDivElement>(null);
  // The button makes room for the answer, and returns with the next position.
  const handover = useFocusHandover(() =>
    checkRef.current?.querySelector<HTMLElement>("button, p"),
  );
  const own = exploration.lines.own;
  const rows: { id: LineId; moves: readonly string[]; value: string | null }[] =
    lines.map(({ id, line }) => ({
      id,
      moves: exploration.lines[id] ?? [],
      value: line.ending
        ? formatTerminalReason(line.ending.reason)
        : line.evaluation && formatEvaluation(line.evaluation),
    }));
  if (own) rows.push({ id: "own", moves: own, value: null });
  const depths = [
    ...new Set(
      lines.flatMap(({ line }) =>
        line.evaluation && line.depth !== null ? [line.depth] : [],
      ),
    ),
  ].sort((left, right) => left - right);
  const fen = explorationFen(exploration);
  const visited = explorationMoves(exploration)
    .slice(0, Math.max(exploration.index - 1, 0))
    .map((move) => move.fen);

  return (
    <section
      className={styles.explorer}
      aria-labelledby={headingId}
      {...handover}
    >
      <h2 id={headingId}>Explore the lines</h2>
      <ul>
        {rows.map(({ id, moves, value }) => (
          <li key={id} data-line={id}>
            <p className={styles.lineName}>
              <span className={styles.swatch} aria-hidden="true" />
              {LINE_NAMES[id]}
              {value && <strong>{value}</strong>}
            </p>
            <p className={styles.lineMoves}>
              {playLine(exploration.startFen, moves).map((move, index) => (
                <button
                  key={index}
                  type="button"
                  aria-current={
                    exploration.line === id && exploration.index === index + 1
                      ? "true"
                      : undefined
                  }
                  onClick={() => onShow(id, index + 1)}
                >
                  {move.label}
                </button>
              ))}
            </p>
          </li>
        ))}
      </ul>
      <div ref={checkRef} className={styles.check}>
        <PositionCheck
          // A new position starts without an answer.
          key={fen}
          fen={fen}
          earlierPositions={
            exploration.index === 0
              ? earlierPositions.slice(0, -1)
              : [...earlierPositions, ...visited]
          }
          evaluate={evaluate}
        />
      </div>
      <p className={styles.help}>
        {depths.length > 0 &&
          `Evaluations at depth ${depths.join(" and ")}; plus is good for White. `}
        Step along with <kbd>Left Arrow</kbd> and <kbd>Right Arrow</kbd>, or
        move any piece to try your own idea.{" "}
        <Link href={reviewHref} className="text-link">
          See this move in the review
        </Link>
      </p>
    </section>
  );
}
