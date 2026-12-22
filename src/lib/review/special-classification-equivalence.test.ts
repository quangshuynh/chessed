import { Chess } from "chess.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OUTCOME_EXPECTATION_SCALE_CENTIPAWNS,
  type ClassificationEvidence,
  type MoveClassification,
} from "@/lib/review/classification";
import { buildWholeGameReview } from "@/lib/review/game-review";
import type {
  EngineCandidate,
  EngineEvaluation,
  GreatConfirmation,
  PositionAnalysis,
} from "@/lib/review/interfaces";
import {
  classifySpecialMove,
  evaluateSpecialMove,
  isGreatConfirmationCandidate,
  needsGreatConfirmation,
  SPECIAL_CLASSIFICATION_POLICY as POLICY,
} from "@/lib/review/special-classification";
import { cp, mate, scriptedReview } from "@/test-support/review-fixtures";

/*
 * Labels come from a shortcut that skips the audit when the audit could only
 * find no label. The audit is the reference: whatever it answers, including an
 * error, the shortcut has to answer too.
 */

type SpecialMoveInput = Parameters<typeof evaluateSpecialMove>[0];

interface Scene {
  fen: string;
  /** The engine's best line. */
  line: string[];
  /** Any other move, used for the runner-up and for a player who missed it. */
  other: string;
}

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const SCENES: readonly Scene[] = [
  // Queen sacrifices and queen wins for both players.
  {
    fen: "4k3/8/6p1/8/8/8/8/3QK3 w - - 0 1",
    line: ["d1h5", "g6h5"],
    other: "d1d2",
  },
  {
    fen: "3qk3/8/8/8/8/6P1/8/4K3 b - - 0 1",
    line: ["d8h4", "g3h4"],
    other: "d8d7",
  },
  {
    fen: "4k3/8/8/8/8/8/4q3/4R1K1 w - - 0 1",
    line: ["e1e2"],
    other: "g1h1",
  },
  {
    fen: "4r1k1/4Q3/8/8/8/8/8/4K3 b - - 0 1",
    line: ["e8e7"],
    other: "g8h8",
  },
  // A check that wins nothing, a quiet move, and the only legal move.
  {
    fen: "6k1/6pp/8/8/8/8/5PPP/R5K1 w - - 0 1",
    line: ["a1a8", "g8f7"],
    other: "a1b1",
  },
  { fen: START, line: ["e2e4", "e7e5"], other: "d2d4" },
  { fen: "7k/8/8/8/8/8/1r6/K7 w - - 0 1", line: ["a1b2"], other: "a1a2" },
  // Promotion, en passant and castling.
  {
    fen: "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",
    line: ["a7a8q", "e8f7"],
    other: "a7a8n",
  },
  {
    fen: "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2",
    line: ["e5d6", "e8d7"],
    other: "e1d1",
  },
  {
    fen: "4k3/8/8/8/8/8/8/4K2R w K - 0 1",
    line: ["e1g1", "e8e7"],
    other: "h1h8",
  },
  // Lines that cannot be replayed.
  { fen: START, line: ["e2e5"], other: "d2d4" },
  { fen: START, line: ["e2e4", "castles"], other: "d2d4" },
];

/** A custom FEN can hold these. No game reaches them, and the audit fails. */
const IMPOSSIBLE_SCENES: Readonly<Record<string, Scene>> = {
  "a king that can be taken": {
    fen: "4k3/8/8/8/8/8/4R3/4K3 w - - 0 1",
    line: ["e2e8"],
    other: "e1d1",
  },
  "an en passant square in front of a king": {
    fen: "8/8/8/3Pk3/8/8/8/4K3 w - e6 0 1",
    line: ["e1d1"],
    other: "e1f1",
  },
  "an en passant square on the mover's own knight": {
    fen: "4k3/8/4N3/3P4/8/8/8/4K3 w - e6 0 1",
    line: ["e1d1"],
    other: "e1f1",
  },
  "castling rights for a king in the corner": {
    fen: "K7/8/8/8/8/8/8/7k w Q - 0 1",
    line: ["a8b8"],
    other: "a8a7",
  },
  "text that is not a position": {
    fen: "nonsense",
    line: ["e2e4"],
    other: "d2d4",
  },
};

/** Just below, on and just above each value: rules change only there. */
const around = (...values: number[]) =>
  values.flatMap((value) => [value - 1e-9, value, value + 1e-9]);

const EXPECTATIONS = [
  0.45,
  ...around(
    POLICY.brilliantMinimumOutcomeExpectation,
    0.6, // From here on, winning a piece counts as routine.
    POLICY.brilliantMaximumPriorOutcomeExpectation,
  ),
  0.97,
];
const SEPARATIONS = [
  0,
  ...around(
    POLICY.brilliantMinimumOutcomeSeparation,
    POLICY.greatConfirmationMinimumSeparation,
    POLICY.greatMinimumOutcomeSeparation,
    POLICY.greatConfirmationMaximumSeparation,
    POLICY.missNarrowMinimumOutcomeSeparation,
  ),
  0.3,
];
const DROPS = [
  null,
  0,
  ...around(
    POLICY.missMinimumOutcomeDrop,
    POLICY.missNarrowMinimumOutcomeSeparation,
  ),
  0.3,
];

/** The player-relative score behind an outcome expectation. */
const centipawnsAt = (expectation: number) =>
  OUTCOME_EXPECTATION_SCALE_CENTIPAWNS *
  Math.log(expectation / (1 - expectation));

const candidate = (
  rank: number,
  principalVariationUci: string[],
  evaluation: EngineEvaluation,
): EngineCandidate => ({
  rank,
  moveUci: principalVariationUci[0],
  evaluation,
  principalVariationUci,
});

function analysis(
  { fen, line }: Scene,
  evaluation: EngineEvaluation,
  extra: Pick<PositionAnalysis, "candidates" | "greatConfirmation"> = {},
): PositionAnalysis {
  return {
    fen,
    evaluation,
    bestMoveUci: line[0],
    principalVariationUci: line,
    limit: { requested: { kind: "depth", value: 12 }, achievedDepth: 12 },
    engine: { name: "Synthetic" },
    ...extra,
  };
}

/** Repeatable pseudo-random numbers, so a failing input fails again. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function generateInput(
  scenes: readonly Scene[],
  random: () => number,
): SpecialMoveInput {
  const pick = <T>(values: readonly T[]): T =>
    values[Math.floor(random() * values.length)];
  const scene = pick(scenes);
  const { fen, line, other } = scene;
  const player = fen.split(" ")[1] === "b" ? "black" : "white";
  const sign = player === "white" ? 1 : -1;
  const score = (expectation: number): EngineEvaluation => {
    const kind = random();
    if (kind < 0.08) return mate(3 * sign);
    if (kind < 0.12) return mate(-3 * sign);
    if (kind < 0.13) return cp(Number.NaN);
    return cp(sign * centipawnsAt(expectation));
  };

  const expectation = pick(EXPECTATIONS);
  const best = candidate(1, line, score(expectation));
  const second = candidate(2, [other], score(expectation - pick(SEPARATIONS)));
  const third = candidate(3, [other], score(0.1));
  const candidates = pick<EngineCandidate[] | undefined>([
    ...Array<EngineCandidate[]>(10).fill([best, second]),
    [best, second, third],
    [second, best],
    [best, { ...second, rank: 3 }],
    [{ ...best, moveUci: other }, second],
    [best],
    [],
    undefined,
  ]);
  const ordinary = pick<MoveClassification>([
    ...(["best", "best", "best", "good", "inaccuracy", "blunder"] as const).map(
      (classification) => ({
        status: "classified" as const,
        classification,
        evidence: { outcomeDrop: pick(DROPS) } as ClassificationEvidence,
      }),
    ),
    { status: "unavailable", reason: "missing-after-analysis" },
  ]);
  const greatConfirmation = pick<GreatConfirmation | undefined>([
    undefined,
    undefined,
    {
      status: "confirmed",
      purpose: "great-boundary",
      original: analysis(scene, best.evaluation),
    },
    {
      status: "unavailable",
      purpose: "great-boundary",
      requested: { kind: "depth", value: POLICY.greatConfirmationDepth },
      reason: "timeout",
    },
  ]);
  return {
    fenBefore: fen,
    playedMoveUci: pick([line[0], other]),
    player,
    ordinary,
    analysisBefore:
      random() < 0.02
        ? null
        : analysis(scene, pick([best.evaluation, score(pick(EXPECTATIONS))]), {
            candidates,
            greatConfirmation,
          }),
    analysisAfter: pick([null, analysis(scene, score(0.5))]),
    terminalResult: pick([
      ...Array<null>(12).fill(null),
      "win",
      "loss",
      "draw",
    ]),
  };
}

/** The answer or the error a call ended with. */
function outcomeOf<T>(run: () => T): { answer: T } | { error: string } {
  try {
    return { answer: run() };
  } catch (error) {
    return { error: String(error) };
  }
}

describe("special classification shortcuts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answer every generated move exactly like the audit", () => {
    const random = createRandom(1);
    const scenes = [
      ...SCENES,
      ...SCENES,
      ...SCENES,
      ...Object.values(IMPOSSIBLE_SCENES),
    ];
    const reached = new Set<string>();
    for (let index = 0; index < 2000; index += 1) {
      const input = generateInput(scenes, random);
      const description = `input ${index}: ${JSON.stringify(input)}`;
      const audit = outcomeOf(() => evaluateSpecialMove(input));
      const label = outcomeOf(() => classifySpecialMove(input));
      if ("error" in audit) {
        expect(label, description).toStrictEqual(audit);
        reached.add("an error");
        continue;
      }
      const { result } = audit.answer;
      expect(label, description).toStrictEqual({ answer: result });
      reached.add(result?.evidence.rule ?? "no label");

      const confirmation = isGreatConfirmationCandidate(audit.answer);
      expect(needsGreatConfirmation(input), description).toBe(confirmation);
      if (confirmation) reached.add("a confirmation");
    }
    // A generator that no longer reaches a rule would prove nothing about it.
    expect([...reached].sort()).toEqual([
      "a confirmation",
      "an error",
      "exceptional-sacrifice",
      "missed-forced-mate",
      "missed-forcing-resource",
      "missed-material-win",
      "narrow-critical-move",
      "no label",
    ]);
  }, 20_000);

  /** A move of no interest: it cost nothing and other moves are as good. */
  const unremarkable = (
    scene: Scene,
    playedMoveUci: string,
  ): SpecialMoveInput => ({
    fenBefore: scene.fen,
    playedMoveUci,
    player: "white",
    ordinary: {
      status: "classified",
      classification: "best",
      evidence: { outcomeDrop: 0 } as ClassificationEvidence,
    },
    analysisBefore: analysis(scene, cp(20), {
      candidates: [
        candidate(1, scene.line, cp(20)),
        candidate(2, [scene.other], cp(18)),
      ],
    }),
    analysisAfter: null,
    terminalResult: null,
  });

  it("replay no line for a move the evaluations already settle", () => {
    const scene = { fen: START, line: ["e2e4", "e7e5"], other: "d2d4" };
    const replay = vi.spyOn(Chess.prototype, "move");
    for (const played of [scene.line[0], scene.other]) {
      const input = unremarkable(scene, played);
      expect(classifySpecialMove(input)).toBeNull();
      expect(needsGreatConfirmation(input)).toBe(false);
    }
    expect(replay).not.toHaveBeenCalled();

    evaluateSpecialMove(unremarkable(scene, scene.other));
    expect(replay).toHaveBeenCalled();
  });

  it.each(Object.entries(IMPOSSIBLE_SCENES))(
    "do not hide that the audit fails on %s",
    (_name, scene) => {
      for (const played of [scene.line[0], scene.other]) {
        const input = unremarkable(scene, played);
        const audit = outcomeOf(() => evaluateSpecialMove(input));
        expect(audit).toHaveProperty("error");
        expect(outcomeOf(() => classifySpecialMove(input))).toEqual(audit);
      }
    },
  );

  it("give every move of a review the label of its audit", () => {
    const { game, positions, review } = scriptedReview(
      `[SetUp "1"]
[FEN "4k3/8/6p1/8/8/8/8/3QK3 w - - 0 1"]

1. Qh5 gxh5 2. Kd2 Kd7 *`,
      [
        [
          [cp(55), "Qh5 gxh5"],
          [cp(-80), "Qd2"],
        ],
        [
          [cp(55), "gxh5 Kd2"],
          [cp(300), "Kd7"],
        ],
        [
          [cp(40), "Kd2 h4"],
          [cp(30), "Ke2"],
        ],
        [
          [mate(-3), "h4 Ke3"],
          [cp(-20), "Kd7"],
        ],
        cp(-20),
      ],
    );
    expect(
      review.moves.map((move) => move.specialClassification?.classification),
    ).toEqual(["brilliant", "great", undefined, "miss"]);

    const withoutSomePositions = positions.map((position, index) =>
      index % 2 === 0 ? position : null,
    );
    const withoutAlternatives = positions.map((position) =>
      position.status === "analyzed"
        ? {
            ...position,
            analysis: {
              ...position.analysis,
              candidates: position.analysis.candidates?.slice(0, 1),
            },
          }
        : position,
    );
    for (const evidence of [
      positions,
      withoutSomePositions,
      withoutAlternatives,
    ]) {
      for (const move of buildWholeGameReview({ game, positions: evidence })
        .moves) {
        const audit = evaluateSpecialMove({
          fenBefore: move.fenBefore,
          playedMoveUci: move.uci,
          player: move.player,
          ordinary: move.classification,
          analysisBefore: move.analysisBefore,
          analysisAfter: move.analysisAfter,
          terminalResult: move.terminalOutcome?.result ?? null,
        });
        expect(move.specialClassification, move.san).toEqual(audit.result);
      }
    }
  });
});
