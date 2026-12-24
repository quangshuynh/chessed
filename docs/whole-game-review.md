# Whole-game review orchestration

Chessed can produce a complete ordinary review through one engine-independent
entry point:

```text
parsed/reconstructed game
  -> normalized position analysis
  -> move-quality observations
  -> selective MultiPV enrichment
  -> optional depth-16 Great confirmation
  -> ordinary and special classifications
  -> whole-game review result
```

`reviewGame` in `src/lib/analysis/review-game.ts` coordinates the asynchronous
analysis stage through an injected `EngineAnalyzer`. It contains no UCI parsing,
perspective arithmetic, classification thresholds, React, or presentation
policy. `buildWholeGameReview` in `src/lib/review/game-review.ts` is the pure
composition boundary and can also build an explicit review from complete or
partial normalized position observations.

## Result contract

`WholeGameReview` contains:

- PGN-derived players, colors, optional ratings, result, time control, date,
  starting FEN, custom-start status, and played-ply count;
- one ordered `ReviewMove` for every parsed move;
- factual classification counts, including unavailable moves; and
- engine/settings/methodology provenance.

The completed result also derives independent White and Black Chessed Accuracy
values from the normalized move evidence. This is cheap pure-domain arithmetic;
it does not add an engine pass. Coverage counts and the separate
`chessed-accuracy-v1` provenance are retained. See
[accuracy scoring](accuracy-scoring.md).

Each reviewed move retains its ply and PGN full-move number, color, SAN, UCI,
before/after FENs, before-position best move and PV, normalized before/after
engine evaluations where available, the complete player-relative observation,
centipawn loss or mate transition where meaningful, terminal outcome,
`playedBestMove`, and the complete classification result and evidence.

Move `n` consumes reconstructed position indexes `n - 1` and `n`. The best move
and PV therefore come from the position before the played move. A terminal final
position is retained as the final move's outcome without an invented post-move
evaluation. Tests assert contiguous PGN order, both player perspectives, and
the final terminal move to guard against off-by-one mapping.

## Progress

The optional callback reports factual work steps and a phase of `analysis`,
`enrichment`, or `confirmation`. During the first pass one reserved step keeps
the meter below completion; after candidate discovery the denominator becomes
the exact position-plus-extra-search count. Terminal positions count as steps
without invoking the engine. Successful review reaches equality only after all
MultiPV enrichment and any depth-16 confirmation completes. The callback is
synchronous and should remain lightweight.

## Cancellation and ownership

Cancellation is fail-fast. The supplied `AbortSignal` is checked between
positions and passed to every engine request. An abort rejects the entire
`reviewGame` promise with the abort reason; no partial `WholeGameReview` is
returned and no classification is fabricated for unfinished moves.

The caller owns the injected analyzer and remains responsible for calling
`dispose()` when it no longer needs it. The browser Stockfish implementation
responds to an in-flight abort by sending `stop` and resetting/terminating its
worker, so cancellation does not leave that search running. Aborting a signal
after a review has already resolved does not retroactively alter the result.

## Review-page lifecycle

The client review page never analyzes by itself. It opens the game from
[the library](local-library.md), and if a review with current evidence is saved,
it rebuilds and shows that review without creating an engine. When saved evidence
exists but cannot be used, the page says why. Which evidence counts as current is
defined in [reusing engine analysis](analysis-cache.md).

An explicit **Analyze Game** (or **Analyze Again**) action creates one
`StockfishAnalyzer` for the whole run and passes it to `reviewGame`. The same
instance analyzes every reconstructed position. The page owns that analyzer and
disposes it after success, failure, cancellation, or unmount; rerenders and move
navigation never create workers.

The page renders the orchestration callback's exact completed/total position
counts in a native accessible progress element, and before that how much of the
engine has been downloaded. Cancellation aborts the run and discards all partial
state. Every run has its own controller, and a report or result that does not
belong to the current one is ignored. If a saved review existed, it returns after
a cancelled or failed run, with a note that it is still the earlier one. Failure
and cancellation both permit a fresh explicit retry.

A completed review is saved at once. If saving fails, the review stays usable and
the page says that it is kept in this tab only. A review that is finished in
another tab appears here too.

## Accuracy in the review UI

After the whole-game review resolves, each compact player row shows that
color's Chessed Accuracy to one decimal place. White's score always belongs to
the White identity and Black's to Black; changing the automatic orientation or
using **Flip Board** moves the identity and its score together without changing
either value. A PGN does not say who the reader is, so its board starts with
White at the bottom until the reader sets **Your side**.

The rows reserve an `Accuracy —` state before analysis and show
`Accuracy Analyzing…` while the engine runs. A first run that fails or is
cancelled shows an explicit unavailable state and cannot retain a partial or
previous-game score.
A null completed value is also unavailable because it has no scoreable moves.
When some moves are unavailable, the row exposes scored and unavailable counts;
complete coverage stays visually compact. Accuracy remains visible at the
starting position and while navigating because it describes the completed game,
not the selected move. "About this review" states which engine, depth, and
number of positions stand behind it, and what accuracy is not: a rating or a win
probability.

Repeated-run tests also resolve an older cancelled promise after its successor
has started. Run identity prevents that stale completion from replacing current
progress or results; retry resets progress and confirmation state to the new
game's initial denominator. Consecutive-confirmation tests cover adjacent White
and Black plies so confirmed evidence cannot cross a position or perspective.

The game is loaded after mount, avoiding server render access to browser-only
storage and the Stockfish Web Worker. Opening a different game resets the
selected ply, the orientation, and the completed review. A link may name a move
(`/review/<id>?ply=30`), and the page then opens at that position.

Selected position index `0` is presented as the starting position and has no
classification. For indexes greater than zero, the selected review record is
`moves[currentPly - 1]`, with an explicit ply identity check. Evaluations are
shown in pawn units from the canonical White perspective (`+0.35`, `-1.42`) and
mates remain distinct (`M3`, `-M2`). The UI does not flip Black-move scores.
Terminal moves retain their ordinary classification and terminal outcome while
the absent post-terminal engine evaluation is labeled as a terminal position.

## Failures and unavailable evidence

Initialization, timeout, worker, invalid-analysis, and other analyzer errors are
fatal to `reviewGame` and reject it unchanged. Continuing after an engine error
could mix settings or conceal an unreliable run, so this interval deliberately
does not do so.

The pure builder accepts missing normalized positions for callers that already
possess a partial set, such as retained results from an interrupted external
workflow. Lower layers then produce explicit missing-before or missing-after
observations, and classification remains unavailable. Null values and the
unavailable count are retained rather than replaced with neutral evaluations.
Structurally inconsistent normalized data still throws.

## Repeated positions

Every distinct reconstructed non-terminal FEN is analyzed once per invocation.
No board-only cache is used. Repeated piece placement is not enough to establish
identical review state: FEN halfmove/fullmove counters affect rule state, and
threefold repetition depends on game history outside a single FEN. The
history-aware terminal check can therefore identify the final repetition while
earlier occurrences remain ordinary analyzed positions. Only the evidence of
complete games is [stored and reused](analysis-cache.md#why-whole-games-only).

## Provenance

The result retains unique engine names/versions, requested analysis limits, the
minimum and maximum achieved depth, analyzed/terminal/unavailable position
counts, and the methodology identifier `chessed-review-v3`. The identifier
describes Chessed's review methodology rather than a deployment or package
version.

## What a finished review feeds

One completed review is the only source of everything around it: accuracy, the
[evaluation graph](evaluation-graph.md), [move explanations](move-explanations.md),
the [game summary](game-summary.md), the [Markdown report](review-export.md), and
the [positions to practice](mistake-training.md). None of them runs the engine to
be shown.

There is no time estimate, performance estimate, coaching, opening analysis, or
server-side Stockfish.

## Falsification coverage

Synthetic analyzer tests are designed to fail on position/ply off-by-one errors,
wrong Black perspective, reordered or duplicate plies, a dropped terminal move,
stale progress, cancellation that continues searching, bypassed classification
policy, hidden unavailable defaults, lost PGN metadata, missing provenance, or
unsafe repetition reuse. Real Stockfish is not invoked because its adapter is
already independently tested and would make orchestration tests slow and
nondeterministic.
