import { useEffect, useReducer, useRef, useState } from "react";

import type { EngineFactory } from "@/lib/review/interfaces";
import {
  createPracticeEngine,
  type PracticeEngine,
} from "@/lib/training/practice-engine";
import type { PracticeOutcome } from "@/lib/training/practice-outcome";
import type { PracticePosition } from "@/lib/training/practice-positions";
import {
  practiceReducer,
  startPractice,
} from "@/lib/training/practice-session";

/**
 * One sitting: the session's state, the engine that judges unclear answers,
 * and a report for every position the moment the player is done with it.
 */
export function usePracticeSession(options: {
  initialPositions: readonly PracticePosition[];
  gamePositions: readonly string[];
  analyzerFactory: EngineFactory;
  onOutcome: (ply: number, outcome: PracticeOutcome) => void;
}) {
  const { analyzerFactory, gamePositions, onOutcome } = options;
  const [session, dispatch] = useReducer(
    practiceReducer,
    options.initialPositions,
    startPractice,
  );
  const engineRef = useRef<PracticeEngine | null>(null);
  const [engineLoading, setEngineLoading] = useState(false);
  const reportedRef = useRef(0);
  const { attemptUci, index, positions, results, step } = session;
  const finished = step === "finished";
  const open = !finished && results[index] === null;

  // The engine lives exactly as long as there is something to judge.
  useEffect(() => {
    if (finished) return;
    const engine = createPracticeEngine({
      analyzerFactory: () =>
        analyzerFactory({ onLoading: (share) => setEngineLoading(share < 1) }),
    });
    engineRef.current = engine;
    return () => {
      engineRef.current = null;
      engine.dispose();
    };
  }, [analyzerFactory, finished]);

  // Exercises come from the review's quick search. While the player thinks, a
  // deeper one takes back those with nothing to find after all.
  useEffect(() => {
    const engine = engineRef.current;
    if (!open || !engine) return;
    const controller = new AbortController();
    void engine
      .reconsider(positions[index], controller.signal)
      .then((judgement) => {
        if (!judgement || controller.signal.aborted) return;
        dispatch({ type: "withdrawn", index, judgement });
      });
    return () => controller.abort();
  }, [index, open, positions]);

  useEffect(() => {
    const engine = engineRef.current;
    if (step !== "checking" || !attemptUci || !engine) return;
    const controller = new AbortController();
    const position = positions[index];
    engine
      .judge({
        position,
        attemptUci,
        earlierPositions: gamePositions.slice(0, position.move.ply),
        signal: controller.signal,
      })
      .then(
        (judgement) => {
          if (controller.signal.aborted) return;
          dispatch({ type: "judged", index, uci: attemptUci, judgement });
        },
        // Only an abandoned check rejects, and nobody waits for that one.
        () => undefined,
      );
    return () => controller.abort();
  }, [attemptUci, gamePositions, index, positions, step]);

  // Results arrive in order, so everything after the last report is new.
  useEffect(() => {
    for (;;) {
      const result = results[reportedRef.current];
      if (!result) return;
      onOutcome(positions[reportedRef.current].move.ply, result);
      reportedRef.current += 1;
    }
  }, [onOutcome, positions, results]);

  return { session, dispatch, engineRef, engineLoading };
}
