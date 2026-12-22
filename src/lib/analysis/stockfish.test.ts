import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EngineInitializationError,
  InvalidFenError,
} from "@/lib/analysis/errors";
import { StockfishAnalyzer, type UciWorker } from "@/lib/analysis/stockfish";

const FEN = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";

class FakeWorker implements UciWorker {
  readonly commands: string[] = [];
  readonly terminate = vi.fn();
  private messages: Array<(event: MessageEvent<string>) => void> = [];
  private errors: Array<(event: ErrorEvent) => void> = [];

  postMessage(message: string): void {
    this.commands.push(message);
    if (message === "uci") {
      queueMicrotask(() => {
        this.emit("id name Stockfish 18 Lite");
        this.emit("uciok");
      });
    }
    if (message === "isready") queueMicrotask(() => this.emit("readyok"));
    if (message.startsWith("go depth")) {
      queueMicrotask(() => {
        this.emit("info depth 7 multipv 1 score cp 31 nodes 100 pv e2e4 e7e5");
        this.emit("info depth 7 multipv 2 score cp 22 nodes 100 pv d2d4 d7d5");
        this.emit("info depth 7 multipv 3 score cp 10 nodes 100 pv g1f3 g8f6");
        this.emit("bestmove e2e4 ponder e7e5");
      });
    }
  }

  addEventListener(type: "message" | "error", listener: never): void {
    (type === "message" ? this.messages : this.errors).push(listener);
  }

  removeEventListener(type: "message" | "error", listener: never): void {
    this.messages = this.messages.filter((known) => known !== listener);
    this.errors = this.errors.filter((known) => known !== listener);
  }

  emit(line: string): void {
    for (const listener of this.messages) {
      listener({ data: line } as MessageEvent<string>);
    }
  }

  /** Browsers deliver these even after the worker was terminated. */
  crash(): void {
    for (const listener of this.errors) listener({} as ErrorEvent);
  }
}

/** The computer sleeps: whatever came due meanwhile fires once on waking. */
function sleep(ms: number): void {
  const { clock } = setTimeout as unknown as {
    clock: { jump(ms: number): void };
  };
  clock.jump(ms);
}

describe("StockfishAnalyzer", () => {
  it("analyzes an arbitrary custom FEN and returns normalized data", async () => {
    const worker = new FakeWorker();
    const analyzer = new StockfishAnalyzer({ createWorker: () => worker });
    const result = await analyzer.analyzePosition({
      fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
      limit: { kind: "depth", value: 7 },
      candidateCount: 3,
    });
    expect(result.evaluation).toEqual({
      kind: "centipawns",
      perspective: "white",
      value: 31,
    });
    expect(result.bestMoveUci).toBe("e2e4");
    expect(result.principalVariationUci).toEqual(["e2e4", "e7e5"]);
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates?.[1]).toMatchObject({
      rank: 2,
      moveUci: "d2d4",
      evaluation: { kind: "centipawns", value: 22 },
    });
    expect(worker.commands).toContain("setoption name MultiPV value 3");
    expect(result.limit).toEqual({
      requested: { kind: "depth", value: 7 },
      achievedDepth: 7,
    });
    expect(worker.commands.filter((command) => command === "uci")).toHaveLength(
      1,
    );
    analyzer.dispose();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("rejects invalid FEN before creating a worker", async () => {
    const createWorker = vi.fn(() => new FakeWorker());
    const analyzer = new StockfishAnalyzer({ createWorker });
    await expect(
      analyzer.analyzePosition({ fen: "invalid" }),
    ).rejects.toBeInstanceOf(InvalidFenError);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("does not initialize when already cancelled", async () => {
    const worker = new FakeWorker();
    const analyzer = new StockfishAnalyzer({ createWorker: () => worker });
    const controller = new AbortController();
    controller.abort();
    await expect(
      analyzer.analyzePosition({
        fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.commands).toHaveLength(0);
  });

  it("compares only the requested moves, independent of earlier searches", async () => {
    const worker = new FakeWorker();
    const analyzer = new StockfishAnalyzer({ createWorker: () => worker });
    await analyzer.analyzePosition({
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      limit: { kind: "depth", value: 7 },
      candidateCount: 2,
      searchMoves: ["e2e4", "g1f3"],
      independent: true,
    });
    expect(worker.commands.slice(-4)).toEqual([
      "setoption name MultiPV value 2",
      "setoption name Clear Hash",
      "position fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "go depth 7 searchmoves e2e4 g1f3",
    ]);
  });

  it("leaves ordinary searches exactly as they were", async () => {
    const worker = new FakeWorker();
    const analyzer = new StockfishAnalyzer({ createWorker: () => worker });
    await analyzer.analyzePosition({
      fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
      limit: { kind: "depth", value: 7 },
    });
    expect(worker.commands.slice(-3)).toEqual([
      "setoption name MultiPV value 1",
      "position fen 4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
      "go depth 7",
    ]);
  });

  it.each([
    ["an illegal move", ["e2e4", "e2e5"]],
    ["another side's move", ["e7e5"]],
    ["text that is not a move", ["e2e4\nquit"]],
    ["a promotion without its piece", ["a7a8"]],
    ["no moves at all", []],
  ])("refuses to restrict a search to %s", async (_, searchMoves) => {
    // The engine would silently ignore these and search something else.
    const worker = new FakeWorker();
    const analyzer = new StockfishAnalyzer({ createWorker: () => worker });
    await expect(
      analyzer.analyzePosition({
        fen: "4k3/P7/8/8/8/8/4P3/4K3 w - - 0 1",
        searchMoves,
      }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(worker.commands).toHaveLength(0);
  });
});

describe("starting the engine", () => {
  /** Says nothing until its engine file has arrived, like the real one. */
  class DownloadingWorker extends FakeWorker {
    private arrived = false;
    private readonly waiting: string[] = [];

    postMessage(message: string): void {
      if (this.arrived) super.postMessage(message);
      else this.waiting.push(message);
    }

    finishDownload(): void {
      this.arrived = true;
      for (const message of this.waiting) super.postMessage(message);
    }
  }

  function startSlowly(signal?: AbortSignal) {
    vi.useFakeTimers();
    const worker = new DownloadingWorker();
    let report: (share: number) => void = () => undefined;
    const heard: number[] = [];
    const analyzer = new StockfishAnalyzer({
      createWorker: (onDownload) => {
        report = onDownload;
        return worker;
      },
      onLoading: (share) => heard.push(share),
      timeoutMs: 30_000,
    });
    const analysis = analyzer.analyzePosition({ fen: FEN, signal });
    const outcome = analysis.then(
      ({ bestMoveUci }) => bestMoveUci,
      (error: Error) => error.name,
    );
    return {
      analyzer,
      heard,
      outcome,
      report: (share: number) => report(share),
      worker,
    };
  }

  afterEach(() => vi.useRealTimers());

  it("waits for a slow download as long as it moves forward", async () => {
    const { outcome, report, worker } = startSlowly();
    for (const share of [0.2, 0.4, 0.6, 0.8, 1]) {
      await vi.advanceTimersByTimeAsync(20_000);
      report(share);
    }
    worker.finishDownload();
    await expect(outcome).resolves.toBe("e2e4");
  });

  it("gives up on a download that stands still", async () => {
    const { outcome, report, worker } = startSlowly();
    await vi.advanceTimersByTimeAsync(20_000);
    report(0.5);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(outcome).resolves.toBe("EngineInitializationError");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("does not hold the time a computer slept against the download", async () => {
    const { outcome, worker } = startSlowly();
    await vi.advanceTimersByTimeAsync(20_000);
    sleep(8 * 60 * 60_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(worker.terminate).not.toHaveBeenCalled();
    worker.finishDownload();
    await expect(outcome).resolves.toBe("e2e4");
  });

  it("leaves the next engine alone when the broken one fails twice", async () => {
    vi.useFakeTimers();
    const broken = new DownloadingWorker();
    const working = new FakeWorker();
    const workers = [broken, working];
    const analyzer = new StockfishAnalyzer({
      createWorker: () => workers.shift()!,
    });
    const outcomes = [1, 2].map(() =>
      analyzer.analyzePosition({ fen: FEN }).then(
        ({ bestMoveUci }) => bestMoveUci,
        (error: Error) => error.name,
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    broken.crash();
    // The queued search asks for the next engine before the second report.
    await vi.waitUntil(() => workers.length === 0);
    broken.crash();
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(Promise.all(outcomes)).resolves.toEqual([
      "EngineInitializationError",
      "e2e4",
    ]);
    expect(working.terminate).not.toHaveBeenCalled();
  });

  it("passes on how much has arrived, but not after giving up", async () => {
    const { heard, outcome, report } = startSlowly();
    await vi.advanceTimersByTimeAsync(10_000);
    report(0.25);
    report(0.5);
    await vi.advanceTimersByTimeAsync(30_000);
    await outcome;
    report(0.75);
    expect(heard).toEqual([0.25, 0.5]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("skips a search that was called off while the engine loaded", async () => {
    const controller = new AbortController();
    const { analyzer, outcome, worker } = startSlowly(controller.signal);
    await vi.advanceTimersByTimeAsync(1_000);
    controller.abort();
    const next = analyzer.analyzePosition({ fen: FEN });
    worker.finishDownload();
    await expect(outcome).resolves.toBe("AbortError");
    await expect(next).resolves.toMatchObject({ bestMoveUci: "e2e4" });
    const searches = worker.commands.filter((line) => line.startsWith("go "));
    expect(searches).toHaveLength(1);
    expect(worker.terminate).not.toHaveBeenCalled();
  });
});

describe("an engine that breaks off while it searches", () => {
  afterEach(() => vi.useRealTimers());

  /** Gets ready like the real one, then thinks without ever answering. */
  class ThinkingWorker extends FakeWorker {
    postMessage(message: string): void {
      if (message.startsWith("go ")) this.commands.push(message);
      else super.postMessage(message);
    }
  }

  async function startSearch(signal?: AbortSignal) {
    vi.useFakeTimers();
    const thinking = new ThinkingWorker();
    const fresh = new FakeWorker();
    const workers = [thinking, fresh];
    const analyzer = new StockfishAnalyzer({
      createWorker: () => workers.shift()!,
      timeoutMs: 30_000,
    });
    const search = analyzer.analyzePosition({ fen: FEN, signal });
    const outcome = search.then(
      ({ bestMoveUci }) => bestMoveUci,
      (error: Error) => error.name,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(thinking.commands.at(-1)).toMatch(/^go /);
    return { analyzer, fresh, outcome, thinking };
  }

  it("reports a crash and continues with a new engine", async () => {
    const { analyzer, fresh, outcome, thinking } = await startSearch();
    const next = analyzer.analyzePosition({ fen: FEN });
    thinking.crash();
    await expect(outcome).resolves.toBe("EngineAnalysisError");
    expect(thinking.terminate).toHaveBeenCalledOnce();
    thinking.crash();
    await expect(next).resolves.toMatchObject({ bestMoveUci: "e2e4" });
    expect(fresh.terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up after thirty seconds without an answer", async () => {
    const { analyzer, outcome, thinking } = await startSearch();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(thinking.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(outcome).resolves.toBe("EngineTimeoutError");
    expect(thinking.commands.at(-1)).toBe("stop");
    expect(thinking.terminate).toHaveBeenCalledOnce();
    await expect(analyzer.analyzePosition({ fen: FEN })).resolves.toMatchObject(
      { bestMoveUci: "e2e4" },
    );
  });

  it("does not count the time a computer slept", async () => {
    const { outcome, thinking } = await startSearch();
    await vi.advanceTimersByTimeAsync(20_000);
    sleep(8 * 60 * 60_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(thinking.terminate).not.toHaveBeenCalled();
    thinking.emit("info depth 12 multipv 1 score cp 31 nodes 100 pv e2e4");
    thinking.emit("bestmove e2e4");
    await expect(outcome).resolves.toBe("e2e4");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops at once when it is called off", async () => {
    const controller = new AbortController();
    const { outcome, thinking } = await startSearch(controller.signal);
    controller.abort();
    await expect(outcome).resolves.toBe("AbortError");
    expect(thinking.commands.at(-1)).toBe("stop");
    expect(thinking.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends the search and the worker when it is disposed", async () => {
    const { analyzer, outcome, thinking } = await startSearch();
    analyzer.dispose();
    await expect(outcome).resolves.toBe("EngineAnalysisError");
    expect(thinking.terminate).toHaveBeenCalledOnce();
    await expect(analyzer.analyzePosition({ fen: FEN })).rejects.toBeInstanceOf(
      EngineInitializationError,
    );
    expect(vi.getTimerCount()).toBe(0);
  });
});
