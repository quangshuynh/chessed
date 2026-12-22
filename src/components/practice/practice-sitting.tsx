import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import type { BoardArrow } from "@/components/board/board";
import {
  BoardControls,
  FlipButton,
  StepControls,
} from "@/components/board/board-controls";
import { boardEntry } from "@/components/board/board-keys";
import { MatchBoard } from "@/components/board/match-board";
import { GameRibbon, type RibbonMark } from "@/components/game-ribbon";
import { useOverdue } from "@/components/use-overdue";
import { useStepKeys } from "@/components/use-step-keys";
import workspace from "@/components/workspace.module.css";
import { applyUci, type BoardMove } from "@/lib/chess/board-moves";
import { getMoveSound } from "@/lib/chess/move-sound";
import type { ParsedReviewGame } from "@/lib/chess/types";
import type { SavedGame } from "@/lib/library/saved-game";
import type { EngineFactory } from "@/lib/review/interfaces";
import type { PlayerColor } from "@/lib/review/move-quality";
import type { playNavigationSound } from "@/lib/review/navigation-sound";
import { readPreferences } from "@/lib/settings/preferences";
import {
  explorationFen,
  explorationMoves,
  exploreLines,
  playMove,
  showLine,
  stepAlong,
  type Exploration,
} from "@/lib/training/exploration";
import {
  describeHint,
  describeJudgement,
  describeSolution,
  describeTask,
  type PracticeFeedback,
} from "@/lib/training/feedback";
import { practiceLines } from "@/lib/training/practice-lines";
import type { PracticeOutcome } from "@/lib/training/practice-outcome";
import type { PracticePosition } from "@/lib/training/practice-positions";
import type { PracticeSession } from "@/lib/training/practice-session";

import { LineExplorer } from "./line-explorer";
import { MoveEntry } from "./move-entry";
import styles from "./practice.module.css";
import { usePracticeSession } from "./use-practice-session";

/** Engine lines get unreliable towards their end, so only the start is shown. */
const SHOWN_LINE_MOVES = 10;
/** Most answers are checked before a message about it could be read. */
const CHECK_NOTICED_AFTER_MS = 350;
const OPPOSITE: Record<PlayerColor, PlayerColor> = {
  white: "black",
  black: "white",
};

const squaresOf = (uci: string) => ({
  from: uci.slice(0, 2),
  to: uci.slice(2, 4),
});

function feedbackFor(
  session: PracticeSession,
  step: PracticeSession["step"],
  position: PracticePosition,
  engineLoading: boolean,
): PracticeFeedback {
  if (step === "revealed") return describeSolution(position);
  if (step === "answered" && session.judgement) {
    return describeJudgement(position, session.judgement);
  }
  if (step === "checking" && session.attemptUci) {
    const move = applyUci(position.move.fenBefore, session.attemptUci);
    return {
      tone: "neutral",
      headline: `Checking ${move?.san ?? session.attemptUci}…`,
      detail: engineLoading
        ? "Stockfish is still loading. Your move is checked as soon as it is ready."
        : "Stockfish compares it with the best move and the game move.",
    };
  }
  const task = describeTask(position);
  const hint = session.hinted ? describeHint(position) : null;
  return hint ? { ...task, detail: `${task.detail} ${hint}` } : task;
}

/** The lines behind a finished position, opened where they say the most. */
function startExploring(position: PracticePosition, session: PracticeSession) {
  const { attemptUci, judgement, step } = session;
  const lines = practiceLines(position, judgement, attemptUci);
  return {
    lines,
    start: exploreLines(
      position.move.fenBefore,
      Object.fromEntries(
        lines.map(({ id, line }) => [
          id,
          line.lineUci.slice(0, SHOWN_LINE_MOVES),
        ]),
      ),
      step === "answered" && attemptUci
        ? {
            line: lines.some(({ id }) => id === "attempt") ? "attempt" : "game",
            index: 1,
          }
        : { line: "best", index: 0 },
    ),
  };
}

/** Practices a handful of positions, one after the other. */
export function PracticeSitting({
  game,
  parsed,
  side,
  title,
  initialPositions,
  trace,
  marksFor,
  takeFocus,
  analyzerFactory,
  soundPlayer,
  onOutcome,
  onFinish,
}: {
  game: SavedGame;
  parsed: ParsedReviewGame;
  side: PlayerColor;
  title: string;
  initialPositions: readonly PracticePosition[];
  trace: readonly (number | null)[];
  marksFor: (currentPly: number) => RibbonMark[];
  /** Set when a button that is now gone led here. */
  takeFocus: boolean;
  analyzerFactory: EngineFactory;
  soundPlayer: typeof playNavigationSound;
  onOutcome: (ply: number, outcome: PracticeOutcome) => void;
  onFinish: (session: PracticeSession) => void;
}) {
  const { dispatch, engineLoading, engineRef, session } = usePracticeSession({
    initialPositions,
    gamePositions: parsed.positions,
    analyzerFactory,
    onOutcome,
  });
  const finished = session.step === "finished";
  // Before the browser paints, so the last task never shows up again.
  useLayoutEffect(() => {
    if (finished) onFinish(session);
  }, [finished, onFinish, session]);

  const position = session.positions[session.index];
  const { move } = position;
  const done = session.results[session.index] !== null;
  const [orientation, setOrientation] = useState<PlayerColor>(side);
  const boardRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const refusalId = useId();
  /** The last text that was no move, and the position it was meant for. */
  const [refusal, setRefusal] = useState<{
    index: number;
    text: string;
  } | null>(null);
  const refused =
    refusal && refusal.index === session.index && !done ? refusal.text : null;

  const play = useCallback(
    (shown: BoardMove | undefined | null) => {
      if (shown && readPreferences().moveSounds) {
        soundPlayer(getMoveSound(shown));
      }
    },
    [soundPlayer],
  );

  const opened = useMemo(
    () => (done && !finished ? startExploring(position, session) : null),
    [done, finished, position, session],
  );
  // Belongs to one finished position; the next one simply outdates it.
  const [moved, setMoved] = useState<{
    start: Exploration;
    state: Exploration;
  } | null>(null);
  const exploration =
    moved && moved.start === opened?.start
      ? moved.state
      : (opened?.start ?? null);
  const explore = useCallback(
    (change: (state: Exploration) => Exploration) => {
      if (!opened || !exploration) return;
      const next = change(exploration);
      if (next === exploration) return;
      setMoved({ start: opened.start, state: next });
      if (next.index !== exploration.index || next.line !== exploration.line) {
        play(explorationMoves(next)[next.index - 1]);
      }
    },
    [exploration, opened, play],
  );

  const step = (offset: -1 | 1) => explore((state) => stepAlong(state, offset));
  useStepKeys(exploration && step);

  useMoveFocus({
    session,
    takeFocus,
    primaryRef,
    inputRef,
    boardRef,
  });

  function answer(attempt: BoardMove) {
    setRefusal(null);
    play(attempt);
    dispatch({ type: "attempt", uci: attempt.uci });
  }

  const attempted =
    session.attemptUci && !done
      ? applyUci(move.fenBefore, session.attemptUci)
      : null;
  const previous = parsed.moves[move.ply - 2];
  const explored =
    exploration && explorationMoves(exploration)[exploration.index - 1];
  const fen = exploration
    ? explorationFen(exploration)
    : (attempted?.fen ?? move.fenBefore);
  const lastMove =
    explored ?? attempted ?? (previous && squaresOf(previous.uci));
  const hint =
    session.hinted && !done && !attempted && move.bestMoveUci
      ? move.bestMoveUci.slice(0, 2)
      : null;
  const arrows: BoardArrow[] =
    exploration?.index === 0
      ? (opened?.lines ?? []).map(({ id, line }) => ({
          ...squaresOf(line.moveUci),
          tone: id,
        }))
      : [];
  const checkIsSlow = useOverdue(
    session.step === "checking",
    CHECK_NOTICED_AFTER_MS,
  );
  const shownStep =
    session.step === "checking" && !checkIsSlow ? "attempting" : session.step;
  const feedback = feedbackFor(session, shownStep, position, engineLoading);
  const onMove = exploration
    ? (next: BoardMove) => explore((state) => playMove(state, next.uci))
    : session.step === "attempting"
      ? answer
      : undefined;
  const steps = exploration ? explorationMoves(exploration) : [];

  return (
    <main className={workspace.page}>
      <div className={workspace.layout}>
        <header className={workspace.header}>
          <h1>{title}</h1>
          <p>
            <Link
              href={`/review/${encodeURIComponent(game.id)}`}
              className="text-link"
            >
              Back to the review
            </Link>
          </p>
        </header>
        <section
          ref={boardRef}
          className={workspace.board}
          aria-label="Practice board"
        >
          <MatchBoard
            id="practice-board"
            game={game}
            fen={fen}
            orientation={orientation}
            lastMove={lastMove}
            arrows={arrows}
            highlight={hint}
            onMove={onMove}
          />
          <BoardControls>
            {exploration ? (
              <StepControls
                place={
                  explored ? explored.label : `Before move ${move.moveNumber}`
                }
                atStart={exploration.index === 0}
                atEnd={exploration.index >= steps.length}
                onStep={step}
              />
            ) : (
              <MoveEntry
                key={session.index}
                fen={move.fenBefore}
                inputRef={inputRef}
                problemId={refused === null ? undefined : refusalId}
                onRefuse={(text) =>
                  setRefusal(
                    text === null ? null : { index: session.index, text },
                  )
                }
                onMove={answer}
              />
            )}
            <FlipButton
              orientation={orientation}
              flipped={orientation !== side}
              onFlip={() => setOrientation((color) => OPPOSITE[color])}
            />
          </BoardControls>
        </section>
        <div className={`${workspace.side} ${styles.panel}`}>
          <div className={styles.progress}>
            <GameRibbon trace={trace} marks={marksFor(move.ply)} />
            <p>
              Position {session.index + 1} of {session.positions.length}
            </p>
          </div>
          <div className={styles.feedback}>
            {refused !== null && (
              <p
                id={refusalId}
                className="notice"
                data-tone="error"
                role="alert"
              >
                “{refused}” is not a legal move here, or it fits more than one.
                Write it like Nf3, Nbd7, e8=Q, or g1f3.
              </p>
            )}
            <div role="status" data-tone={feedback.tone}>
              <h2>{feedback.headline}</h2>
              <p>{feedback.detail}</p>
            </div>
            <div className={styles.actions}>
              {done ? (
                <button
                  ref={primaryRef}
                  type="button"
                  className="button button-primary"
                  onClick={() => dispatch({ type: "next" })}
                >
                  {session.index + 1 < session.positions.length
                    ? "Next position"
                    : "Finish"}
                </button>
              ) : (
                <>
                  {shownStep === "answered" && (
                    <button
                      ref={primaryRef}
                      type="button"
                      className="button button-primary"
                      onClick={() => dispatch({ type: "retry" })}
                    >
                      Try again
                    </button>
                  )}
                  {shownStep === "checking" && (
                    <button
                      type="button"
                      className="button"
                      onClick={() => dispatch({ type: "take-back" })}
                    >
                      Take back
                    </button>
                  )}
                  {shownStep === "attempting" && (
                    <button
                      type="button"
                      className="button"
                      onClick={() => dispatch({ type: "hint" })}
                      aria-disabled={session.hinted}
                    >
                      Hint
                    </button>
                  )}
                  <button
                    type="button"
                    className="button"
                    onClick={() => dispatch({ type: "reveal" })}
                  >
                    Show solution
                  </button>
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => dispatch({ type: "skip" })}
                  >
                    Skip
                  </button>
                </>
              )}
            </div>
          </div>
          {opened && exploration && (
            <LineExplorer
              exploration={exploration}
              lines={opened.lines}
              earlierPositions={parsed.positions.slice(0, move.ply)}
              reviewHref={`/review/${encodeURIComponent(game.id)}?ply=${move.ply}`}
              evaluate={(shownFen, signal) =>
                engineRef.current?.evaluate(shownFen, signal) ??
                Promise.reject(new Error("Practice has ended."))
              }
              onShow={(line, index) =>
                explore((state) => showLine(state, line, index))
              }
            />
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * Controls come and go with every verdict. Focus follows to the next useful
 * one, and back to however the player last entered a move.
 */
function useMoveFocus({
  session,
  takeFocus,
  primaryRef,
  inputRef,
  boardRef,
}: {
  session: PracticeSession;
  takeFocus: boolean;
  primaryRef: RefObject<HTMLButtonElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  boardRef: RefObject<HTMLElement | null>;
}) {
  const { attemptUci, index, step } = session;
  const seenRef = useRef<string | null>(takeFocus ? "elsewhere" : null);
  const typedRef = useRef(false);

  useEffect(() => {
    const seen = seenRef.current;
    const now = `${index}:${step}:${step === "checking" && attemptUci}`;
    seenRef.current = now;
    if (seen === null || seen === now) return;
    if (step === "checking") {
      typedRef.current =
        inputRef.current?.form?.contains(document.activeElement) ?? false;
    } else if (step === "answered" || step === "revealed") {
      primaryRef.current?.focus();
    } else if (step === "attempting") {
      if (typedRef.current) inputRef.current?.focus();
      else boardEntry(boardRef.current)?.focus();
    }
  }, [attemptUci, boardRef, index, inputRef, primaryRef, step]);
}
