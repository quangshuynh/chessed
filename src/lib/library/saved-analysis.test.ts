import { describe, expect, it } from "vitest";

import {
  buildEvaluationGraph,
  toEvaluationTrace,
} from "@/lib/review/evaluation-graph";
import type { WholeGameReview } from "@/lib/review/game-review";
import {
  cp,
  FAILED_CONFIRMATION,
  mate,
  scriptedReview,
  withFailedConfirmation,
} from "@/test-support/review-fixtures";

import { analysisCacheKey } from "./analysis-profile";
import { identifyGame } from "./identity";
import {
  decodeAnalysis,
  encodeAnalysis,
  summarizeReview,
  type SavedAnalysis,
} from "./saved-analysis";
import { sha256Hex } from "./sha256";

const COMPLETED = "2026-10-04T12:00:00.000Z";

const { game, review } = scriptedReview(
  "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#",
  [
    cp(30),
    cp(30),
    cp(20),
    cp(20),
    cp(0),
    [
      [cp(0), "g6 Qf3 Nf6"],
      [cp(20), "Qe7 Nf3"],
      [cp(35), "Qf6 Nf3"],
    ],
    mate(1),
  ],
);
const { contentKey } = identifyGame({ game });

function encode(target: WholeGameReview = review): SavedAnalysis {
  const record = encodeAnalysis({
    contentKey,
    review: target,
    completedAt: COMPLETED,
  });
  if (!record) throw new Error("The review should be storable.");
  return record;
}

const decode = (value: unknown) => decodeAnalysis({ value, contentKey, game });

/** Re-signs a tampered record, so only deeper validation can reject it. */
function resigned(record: SavedAnalysis, evidence: string): SavedAnalysis {
  return {
    ...record,
    evidence,
    checksum: sha256Hex(`${record.key}\n${evidence}`),
  };
}

describe("storing engine evidence", () => {
  it("rebuilds an identical review from raw observations alone", () => {
    const record = structuredClone(encode());
    expect(record.key).toBe(analysisCacheKey(contentKey));
    // Derived results are recomputed, never read back.
    expect(record.evidence).not.toMatch(/blunder|accuracy|classification/);
    expect(decode(record)).toEqual(review);
  });

  it("refuses evidence with gaps", () => {
    const partial: WholeGameReview = {
      ...review,
      moves: review.moves.map((move, index) =>
        index === 2 ? { ...move, analysisAfter: null } : move,
      ),
    };
    expect(
      encodeAnalysis({ contentKey, review: partial, completedAt: COMPLETED }),
    ).toBeNull();
  });

  it.each([
    ["another engine", { engine: { name: "Other", version: "18" } }],
    [
      "another engine version",
      { engine: { name: "Stockfish 18 Lite WASM", version: "19" } },
    ],
    [
      "another search budget",
      {
        limit: {
          requested: { kind: "depth" as const, value: 8 },
          achievedDepth: 8,
        },
      },
    ],
  ])("refuses evidence from %s", (_name, change) => {
    const foreign: WholeGameReview = {
      ...review,
      moves: review.moves.map((move, index) =>
        index === 0 && move.analysisAfter
          ? { ...move, analysisAfter: { ...move.analysisAfter, ...change } }
          : move,
      ),
    };
    expect(
      encodeAnalysis({ contentKey, review: foreign, completedAt: COMPLETED }),
    ).toBeNull();
  });

  it("refuses evidence that lacks a double check the engine failed at", () => {
    // Stored, it would withhold a Great move forever without saying why.
    expect(
      encodeAnalysis({
        contentKey,
        review: withFailedConfirmation(review),
        completedAt: COMPLETED,
      }),
    ).toBeNull();
  });
});

describe("reading engine evidence back", () => {
  it.each<[string, (record: SavedAnalysis) => unknown]>([
    ["nothing", () => undefined],
    ["a record without evidence", (r) => ({ ...r, evidence: undefined })],
    [
      "one altered character",
      (r) => ({
        ...r,
        evidence: r.evidence.replace('"value":20', '"value":21'),
      }),
    ],
    [
      "truncated evidence",
      (r) => ({
        ...r,
        evidence: r.evidence.slice(0, -40),
      }),
    ],
    [
      "evidence filed under another game",
      (r) => ({
        ...r,
        key: analysisCacheKey("0".repeat(32)),
      }),
    ],
    [
      "evidence for another engine profile",
      (r) => ({
        ...r,
        key: `${contentKey}.0123456789abcdef`,
      }),
    ],
    ["an unreadable completion time", (r) => ({ ...r, completedAt: "soon" })],
    ["signed text that is not JSON", (r) => resigned(r, "not json")],
    ["signed JSON of the wrong shape", (r) => resigned(r, '{"a":1}')],
    [
      "signed evidence with a missing position",
      (r) => resigned(r, JSON.stringify(JSON.parse(r.evidence).slice(1))),
    ],
    [
      "signed evidence that lacks a double check",
      (r) => {
        const [first, ...rest] = JSON.parse(r.evidence);
        first.analysis.greatConfirmation = FAILED_CONFIRMATION;
        return resigned(r, JSON.stringify([first, ...rest]));
      },
    ],
    [
      "signed evidence with an illegal best move",
      (r) =>
        resigned(
          r,
          r.evidence.replace('"bestMoveUci":"e2e4"', '"bestMoveUci":"e2e5"'),
        ),
    ],
  ])("rejects %s", (_name, tamper) => {
    expect(decode(tamper(encode()))).toBeNull();
  });

  it("does not apply one game's evidence to another", () => {
    const other = scriptedReview("1. d4 d5", [cp(1), cp(1), cp(1)]);
    expect(
      decodeAnalysis({ value: encode(), contentKey, game: other.game }),
    ).toBeNull();
  });
});

describe("review summary for the library", () => {
  it("counts each player's errors and practice positions", () => {
    const record = encode();
    const summary = summarizeReview({ review, analysis: record });
    expect(summary).toMatchObject({
      analysisKey: record.key,
      completedAt: COMPLETED,
      evidenceBytes: record.evidence.length,
      white: { blunders: 0, mistakes: 0, misses: 0 },
      black: { blunders: 1, mistakes: 0, misses: 0 },
    });
    expect(summary.white.practicePlies.mistakes).toEqual([]);
    expect(summary.black.practicePlies.mistakes).toEqual([6]);
    expect(summary.evaluationTrace).toEqual(
      toEvaluationTrace(buildEvaluationGraph(review)),
    );
    expect(summary.evaluationTrace).toHaveLength(review.moves.length + 1);
    expect(summary.white.accuracy).toBe(review.accuracy.white.value);
    expect(summary.black.accuracy).toBe(review.accuracy.black.value);
  });

  it("counts a move once, under the label the review shows for it", () => {
    const missed = scriptedReview(
      '[SetUp "1"]\n[FEN "4r1k1/3Q2pp/1p2p1b1/3p2q1/P3p3/BP4b1/6PP/5R1K w - - 0 28"]\n\n28. hxg3 Qh5+ *',
      [
        [
          [mate(2), "Qxe8+"],
          [mate(3), "Qxe6+"],
          [cp(300), "Bd6"],
        ],
        cp(-366),
        cp(-366),
      ],
    );
    const { white } = summarizeReview({
      review: missed.review,
      analysis: encode(),
    });
    expect(white).toMatchObject({
      inaccuracies: 0,
      mistakes: 0,
      blunders: 0,
      misses: 1,
    });
  });

  it("lists practice moves costliest first, as the next sitting picks them", () => {
    const { review: careless } = scriptedReview(
      "1. e4 e5 2. Ke2 d5 3. Kf3 Nf6",
      [
        cp(30),
        cp(30),
        [[cp(30), "Nf3 Nc6"]],
        cp(-150),
        [[cp(-150), "exd5 Qxd5"]],
        cp(-900),
        cp(-900),
      ],
    );
    const { white } = summarizeReview({ review: careless, analysis: encode() });
    expect(white.practicePlies.mistakes).toEqual([5, 3]);
  });

  it("lists inaccuracies apart, for players who want to practice those too", () => {
    const inaccurate = scriptedReview("1. e4 e5 2. a3", [
      cp(30),
      cp(30),
      [[cp(60), "Nf3 Nc6"]],
      cp(10),
    ]);
    const { white } = summarizeReview({
      review: inaccurate.review,
      analysis: encode(),
    });
    expect(white.inaccuracies).toBe(1);
    expect(white.practicePlies).toEqual({
      mistakes: [],
      withInaccuracies: [3],
    });
  });
});
