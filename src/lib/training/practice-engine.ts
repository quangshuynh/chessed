import type { EngineAnalyzer, EngineEvaluation } from "@/lib/review/interfaces";

import {
  attemptCheckRequest,
  judgeFromCheck,
  judgeFromReview,
  judgeWithoutCheck,
  type AttemptJudgement,
} from "./judge-attempt";
import { bestLine } from "./judged-line";
import { TRAINING_POLICY } from "./policy";
import type { PracticePosition } from "./practice-positions";

export interface ExploredEvaluation {
  evaluation: EngineEvaluation;
  lineUci: readonly string[];
  depth: number;
}

export interface PracticeEngine {
  /**
   * Takes a deeper look at an exercise before anybody has solved it. Resolves
   * to the judgement that withdraws it, or to null when it stands or the engine
   * cannot tell.
   */
  reconsider(
    position: PracticePosition,
    signal?: AbortSignal,
  ): Promise<AttemptJudgement | null>;
  judge(input: {
    position: PracticePosition;
    attemptUci: string;
    earlierPositions: readonly string[];
    signal?: AbortSignal;
  }): Promise<AttemptJudgement>;
  evaluate(fen: string, signal?: AbortSignal): Promise<ExploredEvaluation>;
  dispose(): void;
}

/**
 * Judges answers with as little engine work as fairness allows. At most one
 * engine exists, it is created on first need, and every distinct question is
 * asked once.
 */
export function createPracticeEngine(options: {
  analyzerFactory: () => EngineAnalyzer;
}): PracticeEngine {
  const judgements = new Map<string, AttemptJudgement>();
  const evaluations = new Map<string, ExploredEvaluation>();
  let analyzer: EngineAnalyzer | null = null;
  let disposed = false;

  function engine(): EngineAnalyzer {
    if (disposed) throw new DOMException("Practice has ended.", "AbortError");
    analyzer ??= options.analyzerFactory();
    return analyzer;
  }

  async function check(
    position: PracticePosition,
    attemptUci: string,
    signal?: AbortSignal,
  ): Promise<AttemptJudgement | null> {
    const key = `${position.move.fenBefore}|${attemptUci}`;
    const known = judgements.get(key);
    if (known) return known;
    const analysis = await engine().analyzePosition({
      ...attemptCheckRequest(position, attemptUci),
      signal,
    });
    const judgement = judgeFromCheck({ position, attemptUci, analysis });
    if (judgement) judgements.set(key, judgement);
    return judgement;
  }

  return {
    async reconsider(position, signal) {
      try {
        const { moveUci } = bestLine(position.move);
        const judgement = await check(position, moveUci, signal);
        return judgement?.verdict === "disputed" ? judgement : null;
      } catch {
        return null;
      }
    },

    async judge({ position, attemptUci, earlierPositions, signal }) {
      const settled = judgeFromReview({
        position,
        attemptUci,
        earlierPositions,
      });
      if (settled) return settled;
      try {
        const judgement = await check(position, attemptUci, signal);
        if (judgement) return judgement;
      } catch (error) {
        if (signal?.aborted || disposed) throw error;
      }
      return judgeWithoutCheck({ position, attemptUci });
    },

    async evaluate(fen, signal) {
      const known = evaluations.get(fen);
      if (known) return known;
      const analysis = await engine().analyzePosition({
        fen,
        limit: { kind: "depth", value: TRAINING_POLICY.checkDepth },
        candidateCount: 1,
        independent: true,
        signal,
      });
      const result = {
        evaluation: analysis.evaluation,
        lineUci: analysis.principalVariationUci,
        depth: analysis.limit.achievedDepth,
      };
      evaluations.set(fen, result);
      return result;
    },

    dispose() {
      disposed = true;
      analyzer?.dispose();
      analyzer = null;
    },
  };
}
