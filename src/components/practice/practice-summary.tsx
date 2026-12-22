import Link from "next/link";
import { useEffect, useRef } from "react";

import { GameRibbon, type RibbonMark } from "@/components/game-ribbon";
import { formatGraphPositionLabel } from "@/lib/review/evaluation-graph";
import type { PracticeOutcome } from "@/lib/training/practice-outcome";
import type { PracticeKind } from "@/lib/training/practice-positions";
import {
  summarizePractice,
  type PracticeSession,
} from "@/lib/training/practice-session";

import styles from "./practice.module.css";

function describeResult({ attempts, status }: PracticeOutcome): string {
  switch (status) {
    case "solved":
      return "Solved on the first try";
    case "assisted":
      if (attempts <= 1) return "Solved with a hint";
      return attempts === 2
        ? "Solved on the second try"
        : `Solved on try ${attempts}`;
    case "revealed":
      return "Solution shown";
    case "skipped":
      return "Skipped";
    case "disputed":
      return "Does not count";
  }
}
const KINDS: Record<PracticeKind, string> = {
  blunder: "Blunder",
  mistake: "Mistake",
  miss: "Miss",
  inaccuracy: "Inaccuracy",
};

export function describeRemaining(left: number, next: number): string {
  if (next < left) return `Practice the next ${next}`;
  return left === 1
    ? "Practice the one that is left"
    : `Practice the ${left} that are left`;
}

/** How a sitting went, position by position, and what could come next. */
export function PracticeSummaryView({
  title,
  gameId,
  session,
  trace,
  marks,
  left,
  next,
  available,
  note,
  onContinue,
  onRepeat,
}: {
  title: string;
  gameId: string;
  session: PracticeSession;
  trace: readonly (number | null)[];
  marks: readonly RibbonMark[];
  /** Positions of this game still unsolved, and how many come next. */
  left: number;
  next: number;
  /** Every position of this game that counts. */
  available: number;
  /** Anything to know about where these results are kept. */
  note: string | null;
  onContinue: () => void;
  onRepeat: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  const { assisted, disputed, solved, total } = summarizePractice(session);
  const counted = total - disputed;
  const reviewHref = `/review/${encodeURIComponent(gameId)}`;

  return (
    <main className={styles.page}>
      <h1 ref={headingRef} tabIndex={-1}>
        {counted === 0
          ? "Nothing here counted"
          : `${solved + assisted} of ${counted} solved`}
      </h1>
      <p className={styles.subtitle}>{title}</p>
      <GameRibbon trace={trace} marks={marks} />
      <ol className={styles.results}>
        {session.positions.map(({ kind, move }, index) => {
          const result = session.results[index];
          return (
            <li key={move.ply} data-result={result?.status}>
              <Link href={`${reviewHref}?ply=${move.ply}`}>
                <strong>
                  {formatGraphPositionLabel(
                    move.moveNumber,
                    move.player,
                    move.san,
                  )}
                </strong>
                <span>{KINDS[kind]}</span>
                <span>{result && describeResult(result)}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      {note && <p className="notice">{note}</p>}
      <div className={styles.actions}>
        {left > 0 ? (
          <button
            type="button"
            className="button button-primary"
            onClick={onContinue}
          >
            {describeRemaining(left, next)}
          </button>
        ) : (
          <Link href="/practice" className="button button-primary">
            Choose another game
          </Link>
        )}
        {available > left && (
          <button type="button" className="button" onClick={onRepeat}>
            {available === 1
              ? "Practice it again"
              : `Practice all ${available} again`}
          </button>
        )}
        <Link href={reviewHref} className="button">
          Back to the review
        </Link>
      </div>
    </main>
  );
}
