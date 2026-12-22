import { Chess } from "chess.js";

import { REVIEW_SEARCH_PLAN, WORKER_URL } from "@/lib/analysis/engine-profile";
import {
  EngineAnalysisError,
  EngineInitializationError,
  EngineTimeoutError,
  InvalidFenError,
} from "@/lib/analysis/errors";
import {
  parseBestMove,
  parseEngineIdentity,
  parseUciInfo,
} from "@/lib/analysis/uci";
import type {
  EngineAnalyzer,
  EngineFactory,
  EngineIdentity,
  PositionAnalysis,
  PositionAnalysisRequest,
} from "@/lib/review/interfaces";

export const DEFAULT_ANALYSIS_DEPTH = REVIEW_SEARCH_PLAN.baseline.depth;
export const DEFAULT_CANDIDATE_COUNT = REVIEW_SEARCH_PLAN.baseline.candidates;
export const MAX_CANDIDATE_COUNT = 3;
/** For one search, and for the engine to give a sign of life while it loads. */
const DEFAULT_TIMEOUT_MS = 30_000;
const TIMEOUT_TICKS = 30;

export interface UciWorker {
  postMessage(message: string): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<string>) => void,
  ): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  removeEventListener(
    type: "message",
    listener: (event: MessageEvent<string>) => void,
  ): void;
  removeEventListener(
    type: "error",
    listener: (event: ErrorEvent) => void,
  ): void;
  terminate(): void;
}

export interface StockfishAnalyzerOptions {
  createWorker?: (onDownload: (share: number) => void) => UciWorker;
  /** Hears how much of the engine has arrived, from 0 to 1. */
  onLoading?: (share: number) => void;
  timeoutMs?: number;
}

/** The engine every page uses unless it is given another. */
export const createStockfishAnalyzer: EngineFactory = (options) =>
  new StockfishAnalyzer(options);

function startWorker(onDownload: (share: number) => void): UciWorker {
  const worker = new Worker(WORKER_URL);
  // The loader reports its download to a port, apart from the UCI messages.
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }: MessageEvent<{ percent: number }>) => {
    onDownload(data.percent);
    if (data.percent >= 1) port1.close();
  };
  worker.postMessage({ progressPort: port2 }, [port2]);
  return worker as UciWorker;
}

/**
 * Expires after this much running time; returns a function that calls it off.
 * A computer that wakes from sleep delivers one late tick, where a single
 * timer would find all of its time gone and give up on a healthy engine.
 */
function startTimeout(ms: number, onExpired: () => void): () => void {
  let left = TIMEOUT_TICKS;
  const timer = setInterval(() => {
    left -= 1;
    if (left > 0) return;
    clearInterval(timer);
    onExpired();
  }, ms / TIMEOUT_TICKS);
  return () => clearInterval(timer);
}

export class StockfishAnalyzer implements EngineAnalyzer {
  private worker?: UciWorker;
  private initialization?: Promise<EngineIdentity>;
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;
  private activeCancellation?: (error: Error) => void;
  private readonly createWorker: NonNullable<
    StockfishAnalyzerOptions["createWorker"]
  >;
  private readonly onLoading: StockfishAnalyzerOptions["onLoading"];
  private readonly timeoutMs: number;

  constructor(options: StockfishAnalyzerOptions = {}) {
    this.createWorker = options.createWorker ?? startWorker;
    this.onLoading = options.onLoading;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  analyzePosition(request: PositionAnalysisRequest): Promise<PositionAnalysis> {
    const task = this.queue.then(() => this.runAnalysis(request));
    this.queue = task.catch(() => undefined);
    return task;
  }

  dispose(): void {
    this.disposed = true;
    if (this.activeCancellation) {
      this.activeCancellation(
        new EngineAnalysisError("The analyzer was disposed."),
      );
    } else {
      this.resetWorker();
    }
  }

  private async initialize(): Promise<EngineIdentity> {
    if (this.disposed) {
      throw new EngineInitializationError("The analyzer has been disposed.");
    }
    if (this.initialization) return this.initialization;

    let onDownload: ((share: number) => void) | null = null;
    const worker = this.createWorker((share) => onDownload?.(share));
    this.worker = worker;
    this.initialization = new Promise((resolve, reject) => {
      let identity: EngineIdentity = { name: "Stockfish" };
      let stopTimeout = () => {};
      // Also ends listening: errors of a broken worker still arrive after it
      // was terminated, when the next one may already be at work.
      const stopWaiting = () => {
        stopTimeout();
        onDownload = null;
        this.activeCancellation = undefined;
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };
      const fail = (error: Error) => {
        stopWaiting();
        this.resetWorker();
        reject(error);
      };
      // Counts from the last sign of life: a slow connection may well need
      // longer than this for the whole engine.
      const waitAgain = () => {
        stopTimeout();
        stopTimeout = startTimeout(this.timeoutMs, () =>
          fail(new EngineInitializationError()),
        );
      };
      onDownload = (share) => {
        waitAgain();
        this.onLoading?.(share);
      };
      const onError = () => fail(new EngineInitializationError());
      const onMessage = (event: MessageEvent<string>) => {
        const line = String(event.data).trim();
        identity = parseEngineIdentity(line) ?? identity;
        if (line === "uciok") worker.postMessage("isready");
        if (line === "readyok") {
          stopWaiting();
          resolve(identity);
        }
      };
      worker.addEventListener("error", onError);
      worker.addEventListener("message", onMessage);
      this.activeCancellation = fail;
      waitAgain();
      worker.postMessage("uci");
    });
    return this.initialization;
  }

  private async runAnalysis(
    request: PositionAnalysisRequest,
  ): Promise<PositionAnalysis> {
    if (request.signal?.aborted) {
      throw request.signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    let chess: Chess;
    try {
      chess = new Chess(request.fen);
    } catch {
      throw new InvalidFenError();
    }

    const requested = request.limit ?? {
      kind: "depth" as const,
      value: DEFAULT_ANALYSIS_DEPTH,
    };
    const candidateCount = request.candidateCount ?? DEFAULT_CANDIDATE_COUNT;
    if (
      !Number.isInteger(candidateCount) ||
      candidateCount < 1 ||
      candidateCount > MAX_CANDIDATE_COUNT
    ) {
      throw new RangeError(
        `Candidate count must be an integer from 1 through ${MAX_CANDIDATE_COUNT}.`,
      );
    }
    if (
      !Number.isInteger(requested.value) ||
      requested.value < 1 ||
      requested.value > 99
    ) {
      throw new RangeError(
        "Analysis depth must be an integer from 1 through 99.",
      );
    }
    const searchMoves = request.searchMoves;
    if (searchMoves) {
      // The engine drops unknown moves and may then search all of them.
      const legal = new Set(
        chess
          .moves({ verbose: true })
          .map(({ from, promotion, to }) => `${from}${to}${promotion ?? ""}`),
      );
      if (
        searchMoves.length === 0 ||
        !searchMoves.every((move) => legal.has(move))
      ) {
        throw new RangeError("Search moves must be legal in the position.");
      }
    }

    const identity = await this.initialize();
    request.signal?.throwIfAborted();
    const worker = this.worker;
    if (!worker) throw new EngineInitializationError();

    return new Promise((resolve, reject) => {
      const latestByRank = new Map<
        number,
        NonNullable<ReturnType<typeof parseUciInfo>>
      >();
      let settled = false;
      const finish = (error?: Error, bestMove?: string | null) => {
        if (settled) return;
        settled = true;
        this.activeCancellation = undefined;
        stopTimeout();
        request.signal?.removeEventListener("abort", abort);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        const latest = latestByRank.get(1);
        if (error) {
          this.resetWorker();
          reject(error);
        } else if (!latest || bestMove === undefined) {
          this.resetWorker();
          reject(
            new EngineAnalysisError(
              "Stockfish returned no usable principal variation.",
            ),
          );
        } else {
          const candidates = [...latestByRank.values()]
            .filter((candidate) => candidate.depth === latest.depth)
            .sort((left, right) => left.rank - right.rank)
            .map((candidate) => ({
              rank: candidate.rank,
              moveUci: candidate.principalVariationUci[0],
              evaluation: candidate.evaluation,
              principalVariationUci: candidate.principalVariationUci,
            }));
          resolve({
            fen: chess.fen(),
            evaluation: latest.evaluation,
            bestMoveUci: bestMove,
            principalVariationUci: latest.principalVariationUci,
            candidates,
            limit: { requested, achievedDepth: latest.depth },
            engine: identity,
          });
        }
      };
      const abort = () => {
        worker.postMessage("stop");
        finish(
          request.signal?.reason ?? new DOMException("Aborted", "AbortError"),
        );
      };
      const stopTimeout = startTimeout(this.timeoutMs, () => {
        worker.postMessage("stop");
        finish(new EngineTimeoutError());
      });

      this.activeCancellation = (error) => {
        worker.postMessage("stop");
        finish(error);
      };
      request.signal?.addEventListener("abort", abort, { once: true });
      const onError = () => finish(new EngineAnalysisError());
      const onMessage = (event: MessageEvent<string>) => {
        if (settled) return;
        const line = String(event.data).trim();
        const info = parseUciInfo(line, chess.turn());
        const previous = info ? latestByRank.get(info.rank) : undefined;
        if (info && (!previous || info.depth >= previous.depth)) {
          latestByRank.set(info.rank, info);
        }
        const bestMove = parseBestMove(line);
        if (bestMove !== undefined) finish(undefined, bestMove);
      };
      worker.addEventListener("error", onError);
      worker.addEventListener("message", onMessage);
      worker.postMessage(`setoption name MultiPV value ${candidateCount}`);
      if (request.independent) {
        worker.postMessage("setoption name Clear Hash");
      }
      worker.postMessage(`position fen ${chess.fen()}`);
      worker.postMessage(
        `go depth ${requested.value}${
          searchMoves ? ` searchmoves ${searchMoves.join(" ")}` : ""
        }`,
      );
    });
  }

  private resetWorker(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.initialization = undefined;
  }
}
