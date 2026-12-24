import { describe, expect, it, vi } from "vitest";

import type {
  EngineAnalyzer,
  EngineEvaluation,
  PositionAnalysis,
  PositionAnalysisRequest,
} from "@/lib/review/interfaces";
import { cp, scriptedReview, uciLine } from "@/test-support/review-fixtures";

import { createPracticeEngine } from "./practice-engine";
import { selectPracticePositions } from "./practice-positions";

const { game, review } = scriptedReview("1. e4 e5 2. Nf3 Nc6 3. h4 *", [
  cp(30),
  cp(30),
  cp(30),
  cp(30),
  [
    [cp(120), "Bc4 Bc5"],
    [cp(112), "d4 exd4"],
    [cp(85), "Nc3 Nf6"],
  ],
  cp(-60),
]);
const [position] = selectPracticePositions(review, "white");
const fen = position.move.fenBefore;
const earlierPositions = game.positions.slice(0, position.move.ply);
const uci = (san: string) => uciLine(fen, san)[0];
const answer = (san: string) => ({
  position,
  attemptUci: uci(san),
  earlierPositions,
});

type Reply = (request: PositionAnalysisRequest) => Promise<PositionAnalysis>;

/** Answers like the real adapter: ranked moves at the requested depth. */
function ranking(scores: Record<string, number>): Reply {
  return async (request) => {
    const moves = request.searchMoves ?? [uci("Bc4")];
    const candidates = moves
      .map((moveUci) => ({
        moveUci,
        evaluation: cp(scores[moveUci] ?? 0) as EngineEvaluation,
        principalVariationUci: [moveUci],
      }))
      .sort((a, b) => scores[b.moveUci] - scores[a.moveUci])
      .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
    return {
      fen: request.fen,
      evaluation: candidates[0].evaluation,
      bestMoveUci: candidates[0].moveUci,
      principalVariationUci: candidates[0].principalVariationUci,
      candidates,
      limit: {
        requested: request.limit!,
        achievedDepth: request.limit!.value,
      },
      engine: { name: "Stockfish 18 Lite WASM", version: "18" },
    };
  };
}

function setUp(reply: Reply) {
  const analyzePosition = vi.fn(reply);
  const dispose = vi.fn();
  const analyzerFactory = vi.fn((): EngineAnalyzer => ({
    analyzePosition,
    dispose,
  }));
  return {
    engine: createPracticeEngine({ analyzerFactory }),
    analyzePosition,
    analyzerFactory,
    dispose,
  };
}

const CLOSE = ranking({
  [uci("Bc4")]: 120,
  [uci("a3")]: 95,
  [uci("Nc3")]: -80,
  [uci("h4")]: -60,
});

describe("practice engine", () => {
  it("never starts an engine for an answer the review settles", async () => {
    const { engine, analyzerFactory } = setUp(CLOSE);
    await expect(engine.judge(answer("Bc4"))).resolves.toMatchObject({
      verdict: "solved",
      basis: "review",
    });
    await expect(engine.judge(answer("h4"))).resolves.toMatchObject({
      verdict: "repeated",
    });
    expect(analyzerFactory).not.toHaveBeenCalled();
  });

  it("checks an unclear answer with one bounded search", async () => {
    const { engine, analyzePosition, analyzerFactory } = setUp(CLOSE);
    await expect(engine.judge(answer("a3"))).resolves.toMatchObject({
      verdict: "solved",
      grade: "strong-alternative",
      basis: "check",
      depth: 16,
    });
    expect(analyzerFactory).toHaveBeenCalledTimes(1);
    expect(analyzePosition).toHaveBeenCalledTimes(1);
    expect(analyzePosition.mock.calls[0][0]).toMatchObject({
      fen,
      searchMoves: [uci("Bc4"), uci("a3"), uci("h4")],
      independent: true,
    });
  });

  it("uses one engine and remembers what it already checked", async () => {
    const { engine, analyzePosition, analyzerFactory } = setUp(CLOSE);
    const first = await engine.judge(answer("a3"));
    await engine.judge(answer("Nc3"));
    expect(await engine.judge(answer("a3"))).toEqual(first);
    expect(analyzerFactory).toHaveBeenCalledTimes(1);
    expect(analyzePosition).toHaveBeenCalledTimes(2);
  });

  it("falls back to the review when the engine fails, and tries again", async () => {
    let broken = true;
    const { engine, analyzePosition } = setUp(async (request) => {
      if (broken) throw new Error("The engine could not start.");
      return CLOSE(request);
    });
    await expect(engine.judge(answer("a3"))).resolves.toMatchObject({
      verdict: "inconclusive",
      basis: "review",
    });
    broken = false;
    await expect(engine.judge(answer("a3"))).resolves.toMatchObject({
      verdict: "solved",
      basis: "check",
    });
    expect(analyzePosition).toHaveBeenCalledTimes(2);
  });

  it("falls back when the engine reports only part of the comparison", async () => {
    const { engine } = setUp(async (request) => {
      const complete = await CLOSE(request);
      return { ...complete, candidates: complete.candidates!.slice(0, 1) };
    });
    await expect(engine.judge(answer("a3"))).resolves.toMatchObject({
      verdict: "inconclusive",
    });
  });

  it("reports a cancelled check as cancelled, not as a verdict", async () => {
    const { engine } = setUp(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal!.addEventListener("abort", () => reject(signal!.reason));
        }),
    );
    const controller = new AbortController();
    const pending = engine.judge({
      ...answer("a3"),
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("evaluates an explored position on request", async () => {
    const { engine, analyzePosition } = setUp(CLOSE);
    await expect(engine.evaluate(fen)).resolves.toMatchObject({
      evaluation: cp(120),
      depth: 16,
      lineUci: [uci("Bc4")],
    });
    await engine.evaluate(fen);
    expect(analyzePosition).toHaveBeenCalledTimes(1);
    expect(analyzePosition.mock.calls[0][0]).toMatchObject({
      candidateCount: 1,
      independent: true,
    });
  });

  it("withdraws a position whose mistake does not stand up to a deeper look", async () => {
    const scores = { [uci("Bc4")]: 20, [uci("h4")]: 15 };
    const { engine, analyzePosition } = setUp(ranking(scores));
    await expect(engine.reconsider(position)).resolves.toMatchObject({
      verdict: "disputed",
      best: { moveUci: uci("Bc4"), evaluation: cp(20) },
      game: { moveUci: uci("h4"), evaluation: cp(15) },
    });
    expect(analyzePosition.mock.calls[0][0]).toMatchObject({
      fen,
      limit: { kind: "depth", value: 16 },
      searchMoves: [uci("Bc4"), uci("h4")],
      independent: true,
    });
    // Asked once per position, however often it comes up.
    await engine.reconsider(position);
    expect(analyzePosition).toHaveBeenCalledTimes(1);
  });

  it("keeps a position whose mistake stands, or that it cannot look at", async () => {
    await expect(setUp(CLOSE).engine.reconsider(position)).resolves.toBeNull();
    const partial = setUp(async (request) => {
      const complete = await CLOSE(request);
      return { ...complete, candidates: complete.candidates!.slice(0, 1) };
    });
    await expect(partial.engine.reconsider(position)).resolves.toBeNull();
    const broken = setUp(async () => {
      throw new Error("The engine could not start.");
    });
    await expect(broken.engine.reconsider(position)).resolves.toBeNull();
  });

  it("survives a browser that cannot create an engine at all", async () => {
    const engine = createPracticeEngine({
      analyzerFactory: () => {
        throw new Error("Workers are blocked here.");
      },
    });
    await expect(engine.reconsider(position)).resolves.toBeNull();
    await expect(engine.judge(answer("a3"))).resolves.toMatchObject({
      verdict: "inconclusive",
      basis: "review",
    });
    await expect(engine.evaluate(fen)).rejects.toThrow("Workers are blocked");
  });

  it("releases the engine and refuses work afterwards", async () => {
    const { engine, dispose, analyzerFactory } = setUp(CLOSE);
    await engine.judge(answer("a3"));
    engine.dispose();
    engine.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    await expect(engine.reconsider(position)).resolves.toBeNull();
    await expect(engine.judge(answer("Nc3"))).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(analyzerFactory).toHaveBeenCalledTimes(1);
  });
});
