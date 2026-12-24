# Stockfish analysis architecture

## Decision

Chessed runs the unmodified Stockfish 18 lite, single-threaded WebAssembly build in a browser Web Worker. The worker is loaded lazily and reused within one analysis or one practice sitting; searches submitted to one analyzer are serialized. This keeps engine CPU work off React's main thread while remaining portable across static and public Next.js hosting.

Alternatives considered were main-thread WebAssembly (poor responsiveness), multithreaded WebAssembly (larger and requires cross-origin isolation), a native Node process (not portable to typical serverless Next.js deployments), and a dedicated service (premature operational complexity, cost, concurrency management, and security surface). Browser execution shifts CPU cost to the user and is not suitable for trusted centralized/bulk analysis, but avoids a public CPU-exhaustion endpoint.

## Boundary and score semantics

`EngineAnalyzer` accepts a legal FEN, an optional limit, and an `AbortSignal`. Practice also uses `candidateCount` (one to three ranked lines), `searchMoves` (search only these legal moves), and `independent` (forget earlier searches first, so the result does not depend on what was searched before). Only `src/lib/analysis/stockfish.ts` and `uci.ts` understand UCI. Consumers receive a normalized `PositionAnalysis`.

The engine build, its options, and every search budget are constants in `src/lib/analysis/engine-profile.ts`. The searches use them, and [saved evidence](analysis-cache.md) is identified by them.

Stockfish reports scores for the side to move. The adapter always converts them to **White's perspective**: positive favors White and negative favors Black. Centipawns and mate are separate variants. Mate `+3` means White can force mate in 3; mate `-2` means White is being mated in 2. Mate is never converted to centipawns.

The game helper processes `ParsedReviewGame.positions` in order and associates each non-terminal position with the following move's ply. Terminal positions are identified through chess.js and recorded without asking Stockfish for output. Position `n - 1` and position `n` can therefore be compared with consistent semantics. Move loss is computed in the separate review-domain layer; this adapter computes no classification.

Each position first receives a single-PV search. Review orchestration repeats a
position with a bounded MultiPV of three only when first-pass evidence could
qualify for a special label. The adapter groups final-depth UCI lines by rank
and exposes normalized candidates (rank, root move, White-relative evaluation,
and PV). Raw protocol tokens do not cross the analysis boundary. See the
[special-classification methodology](special-move-classification.md).

A potential Great result with rank-1/rank-2 separation from 0.03 through 0.05
receives one additional depth-16/MultiPV-3 search. Confirmed evidence is
authoritative, while the depth-12 snapshot remains attached as provenance.
If that search fails, it is asked for once more with a fresh worker. Failing again
conservatively disables Great for that move, and such a review is shown but not
saved. Abort still stops and resets the same worker. Searches remain serial and
use no additional worker.

## Limits, lifecycle, and failure

The default is depth 12, overridable from 1 through 99. Fixed depth is more reproducible than fixed wall time, but scores may still change with engine version, build, platform, or search implementation; results retain engine identity and achieved depth.

One analyzer owns at most one worker and runs one search at a time. `dispose()` terminates it. Cancellation sends `stop`, rejects with the abort reason, and terminates the worker so later queued work starts cleanly. A search may take 30 seconds of running time; the time a computer sleeps does not count. Invalid FEN, limits, and moves fail before a search. Initialization, timeout, malformed output, worker errors, and termination never fabricate a score.

Loading is different, because the engine is a 7.3 MB file (about 5.6 MB compressed) and a slow line may need minutes. The 30 seconds count from the last sign of progress, not from the start, and the page shows how much has arrived. If the download breaks off, the page says so at once and offers to try again.

That needs two things the engine's loader does not do by itself, so Chessed starts it through its own small worker file, `public/stockfish-worker.js`. It passes on a failed download, which would otherwise be lost inside the worker, and then runs the unmodified loader. The loader's own progress messages supply the percentage.

Known limitations: the lite build is weaker than full Stockfish; browser performance varies; cancelling resets the worker; a full game uses substantial processor time on the reader's device, which is why it only starts on request. Whole-game orchestration provides engine-independent position progress above this adapter.

## Browser execution path

The review route reads the game from [the library](local-library.md) and reconstructs its positions without starting the engine. If a review with current evidence is saved, it is rebuilt and shown, still without an engine. Otherwise an explicit **Analyze Game** action creates one `StockfishAnalyzer`; its first position lazily starts the worker, which loads the matching WASM. The serial whole-game helper analyzes each non-terminal position and reports factual position progress. `reviewGame` then composes the normalized observations into one completed review, the page disposes the analyzer, and the evidence is saved. Cancellation aborts the run, sends `stop`, terminates the worker, and discards partial output. A retry owns a new analyzer and worker.

A practice sitting owns an analyzer of its own under the same rules. It is described in [practicing your mistakes](mistake-training.md#engine-use).

## Browser validation and measurements

Playwright runs bounded tests against a production Next.js server on port 3100. The tests open a manual PGN through the real homepage, verify analysis is opt-in, observe the dedicated worker and JS/WASM responses, capture advancing progress, await a completed review, navigate the board, cancel a live worker, rerun after cancellation, and use Chromium targets to verify worker termination. Others serve the engine slowly, break its download off, and answer practice positions with it. A 390 px viewport check guards against a SAN PV widening its analysis card. Unit/component tests remain mocked and fast.

`npm run test:e2e:perf` measures an analysis from the click until both accuracies are on screen, and reopening the finished review. The numbers, their date, and the computer they come from are in [reusing engine analysis](analysis-cache.md#measurements): about 0.6 s for 5 positions, 1.9 s for 17, 3.8 s for 31, and 7.6 s for 82 on a current desktop. On a processor from 2019 the same games took 1.1, 3.5, 5.7, and 12.5 s. Browser scheduling, processor, temperature, and the positions themselves all affect them.

On the current desktop, further measurements gave:

| What                                               | Result                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------ |
| Cancel to the page saying so                       | 13 to 24 ms, and the worker gone after 46 to 66 ms                       |
| Longest pause of the page while a review is opened | 50 ms (82 positions)                                                     |
| Engine on a 150 KB/s line                          | Progress from 1.0 s, engine ready at 40 s, short game finished at 41.9 s |
| Engine download breaking off after ten seconds     | Reported about a second later                                            |
| 36 reviews and 12 practice sittings in one tab     | Heap from 3.8 to 8.7 MB, levelling off, no worker left                   |

No physical phone was measured.

## Defensive confirmation soak

The opt-in `npm run test:e2e:soak` target adds an 82-position historical game,
repeated completion/cancellation/retry, a real depth-16 confirmation, narrow
viewport plus 4x CPU throttling, worker target checks, and conservative CDP heap
observations. The measured long run performed 54 MultiPV enrichments and one
confirmation in 8.7 seconds. One worker was present per active run and none
survived completion, cancellation, or navigation. Full conditions and
limitations are in [browser confirmation and lifecycle soak](browser-confirmation-soak.md).

## SAN presentation

Engine evidence retains canonical UCI. `src/lib/chess/notation.ts` creates a chess.js position from the relevant pre-move FEN and legally replays UCI to obtain SAN; SAN rules are not reimplemented. PV conversion advances the same position after every move, preserving captures, disambiguation, castling, promotion, check, checkmate, custom-FEN state, and truncated legal lines. Numbering comes from the FEN fullmove number and side to move, so a Black-starting line begins, for example, `18... Kxh7 19. Ng5+ Kg8`.

Malformed FEN/UCI or any illegal/inconsistent PV makes that presentation unavailable. Chessed does not invent SAN or expose a misleading partial line, while raw UCI remains in the review result for evidence and diagnostics.

## Licensing and distribution

Chessed distributes unmodified `stockfish-18-lite-single.js` and `.wasm` from Stockfish.js 18.0.8 in `public/stockfish`, plus its GPLv3 license. Stockfish.js is Copyright 2026 Chess.com, LLC and credits the Stockfish developers and contributors. It is GPLv3 software, separate from Chessed's MIT-licensed application code and communicating through UCI messages. `public/stockfish-worker.js` is Chessed's own file, lies outside that folder, and changes neither of the two.

Corresponding upstream source and build instructions are available at the [Stockfish.js v18.0.0 release](https://github.com/nmrugg/stockfish.js/releases/tag/v18.0.0) and [source repository](https://github.com/nmrugg/stockfish.js). This records the distribution used; it is not legal advice.
