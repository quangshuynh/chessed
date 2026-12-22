import { useEffect, useMemo, useRef, useState } from "react";

import { boardEntry } from "@/components/board/board-keys";
import { MatchBoard } from "@/components/board/match-board";
import { useFocusHandover } from "@/components/use-focus-handover";
import workspace from "@/components/workspace.module.css";
import type { BoardMove } from "@/lib/chess/board-moves";
import { playLine } from "@/lib/chess/line";

import { EXAMPLE_GAME } from "./example-game";
import styles from "./home-page.module.css";

/** Long enough to see the queen arrive before it is taken. */
const REPLY_DELAY_MS = 600;

function describe(played: number, miss: string | null): string {
  if (played === 0) {
    return miss
      ? `${miss} does not force checkmate in two. Look for a move that leaves Black a single answer.`
      : "Paul Morphy had White here in Paris in 1858. Play the move that forces checkmate.";
  }
  if (played < EXAMPLE_GAME.solution.length) {
    return miss
      ? `${miss} is not checkmate. One move ends the game here.`
      : "Qb8+ gives up the queen, and Black has to take it. Now finish the game.";
  }
  return "Morphy's game ended just like this. Analyze a game of your own, and the moves you missed become exercises too.";
}

/**
 * Practice for someone who has no games here yet. Every reply is known in
 * advance, so trying it out neither starts an engine nor loads one.
 */
export function ExampleExercise() {
  const { black, fen, lastMove, solution, white } = EXAMPLE_GAME;
  const [played, setPlayed] = useState(0);
  const [miss, setMiss] = useState<string | null>(null);
  const line = useMemo(() => playLine(fen, solution), [fen, solution]);
  const last = line.at(played - 1);
  const solved = played === solution.length;
  const blackToMove = played % 2 === 1 && !solved;
  const boardRef = useRef<HTMLElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const handover = useFocusHandover(
    () => againRef.current ?? boardEntry(boardRef.current),
  );

  useEffect(() => {
    if (!blackToMove) return;
    const timer = window.setTimeout(
      () => setPlayed((count) => count + 1),
      REPLY_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [blackToMove]);

  function play({ san, uci }: BoardMove) {
    if (uci === solution[played]) {
      setMiss(null);
      setPlayed(played + 1);
    } else {
      setMiss(san);
    }
  }

  return (
    <>
      <section
        ref={boardRef}
        className={workspace.board}
        aria-label="Example position"
        {...handover}
      >
        <MatchBoard
          id="example-board"
          game={{ white, black }}
          orientation="white"
          fen={played > 0 && last ? last.fen : fen}
          lastMove={played > 0 && last ? last : lastMove}
          onMove={blackToMove || solved ? undefined : play}
        />
      </section>
      <section className={`${workspace.side} ${styles.example}`} {...handover}>
        <div role="status">
          <h2>{solved ? "Checkmate" : "Find the checkmate in two"}</h2>
          <p>{describe(played, miss)}</p>
        </div>
        {solved && (
          <button
            ref={againRef}
            type="button"
            className="button"
            onClick={() => setPlayed(0)}
          >
            Play it again
          </button>
        )}
      </section>
    </>
  );
}
