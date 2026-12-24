# Reusing engine analysis

Analyzing a game is the only slow thing Chessed does. A finished analysis is
therefore stored, and reopening the game rebuilds its review without starting
the engine. This page defines when stored evidence may be used, and when it may
not. Where it is stored, and for how long, is described in
[the local library](local-library.md).

## What is stored and what is derived

Only the raw observations of the engine are stored: for every position its
White-relative evaluation, ranked candidates with their lines, the requested and
achieved depth, and the engine that produced them. Positions that end the game
are stored as such. Where a second, deeper search confirmed a Great move, both
searches are kept.

Everything Chessed concludes from these observations is derived again on every
load: move quality, classifications, Great, Brilliant and Miss, accuracy, the
evaluation graph, explanations, the game summary, and the positions to practice.
A better derivation therefore reaches games that were analyzed long ago without
another engine run. `extractPositionEvidence` and `buildWholeGameReview` are
inverses of each other, and tests hold them to it.

The library also keeps a few headline numbers with each game (accuracy, mistake
counts, a small evaluation trace, and the plies worth practicing), so that lists
do not have to load evidence. They are stamped with the versions of the methods
behind them. Numbers with another stamp are not shown, and are replaced the next
time the game is opened.

## Cache identity

Stored evidence is found under `<content key>.<profile key>`.

The **content key** is a SHA-256 digest of the chess itself:

| Part                   | Why it matters                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------- |
| Variant                | Always `standard`; other variants are refused on import                            |
| Starting position      | The complete FEN, including castling rights, en passant, and move counters         |
| Complete move sequence | The engine's hash table carries over between moves, and repetition depends on them |

The **profile key** is a digest of everything else that shapes the evidence
(`src/lib/library/analysis-profile.ts`):

| Part               | Current value                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| Evidence schema    | `1`                                                                                                    |
| Engine             | Stockfish 18 Lite WASM, version 18, package 18.0.8, and the SHA-256 of the engine file                 |
| Engine options     | 1 thread, 16 MB hash                                                                                   |
| Search plan        | `chessed-search-plan-v1`: depth 12 with one line, depth 12 with three lines, depth 16 with three lines |
| Hash policy        | Shared between the positions of one game                                                               |
| Review methodology | `chessed-review-v3`                                                                                    |

The review methodology is part of the key although classifications are derived,
because it decides which positions receive the extra searches. Accuracy,
training, and graph versions are not, because they only read evidence.

These values are not a description kept next to the engine. The adapter reads its
depths and candidate counts from the same constants
(`src/lib/analysis/engine-profile.ts`), and a test compares the recorded SHA-256
with the engine file in `public/stockfish`. Changing the engine, a budget, or the
methodology changes the key by itself, and old evidence stops matching.

## When evidence is written

A review is stored only when all of this holds:

- every position has evidence, or ends the game by rule;
- every observation names the current engine and the depth the plan asks for;
- no deeper search that a Great move depends on has failed;
- the starting position and every move match the game it is stored for;
- the game is still in the library.

A cancelled, failed, or interrupted analysis stores nothing, and closing the tab
halfway leaves nothing behind. Analyzing a game again keeps the saved review in
place until the new one is complete. If the new run is cancelled or fails, the
saved review is shown again, with a note saying so.

## When evidence is used

Opening a game looks up its current key, and the page says what it found:

| Status   | Meaning                                                                                                     | What the page does                                          |
| -------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Ready    | Evidence for this content and this profile passed every check                                               | Shows the review, its date, and that the engine did not run |
| None     | Never analyzed here                                                                                         | Offers to analyze                                           |
| Outdated | Analyzed with another engine, budget, or methodology                                                        | Says when, and offers to analyze again                      |
| Removed  | Its engine data was given up to save space, by the [limits](local-library.md#limits) or by hand in Settings | Says so, and offers to analyze again                        |
| Damaged  | Failed its checksum or contradicts the game                                                                 | Discards it, and offers to analyze again                    |

If the library cannot be reached at all, the page says that it could not check,
instead of claiming that the game was never analyzed.

Outdated evidence is never displayed or repaired. It counts toward the
[limits](local-library.md#limits), is the first to go when room is needed, and is
deleted when its game is analyzed again or removed.

**Analyze Again** is always available, and always runs the engine for the whole
game.

## Why whole games only

Chessed does not look up single positions, although two games often share an
opening. The engine keeps its hash table between the positions of one game, so an
observation is reproducible as part of that game and not on its own. Taking one
position from another game would silently mix results that were obtained
differently. Repetition and the fifty-move rule also depend on the moves that led
to a position. For the same reason a transposed move order is a different game.

The one deliberate exception is not a mix: games with the same start and the same
moves share their evidence, whoever played them.

## Checks on load

1. The record's key and types are checked.
2. A SHA-256 checksum over the key and the evidence must match.
3. The number of positions must match the game.
4. The review builder compares every position with the reconstructed game and
   rejects evidence that does not belong to it.
5. A review with any position missing is rejected.

## Measurements

`npm run test:e2e:perf` measures the time from the click or page load until both
accuracies are on screen, inside the page and frame by frame. These are medians
with their range, taken on 2026-12-24 with a production build in headless
Chromium on Windows 11 (AMD Ryzen 9 9950X3D):

| Game         | Analyzing it              | Reloading the page  | Opening it from the library |
| ------------ | ------------------------- | ------------------- | --------------------------- |
| 5 positions  | 581 ms (496 to 681)       | 80 ms (68 to 191)   | 45 ms (31 to 46)            |
| 17 positions | 1,862 ms (1,814 to 1,931) | 103 ms (73 to 170)  | 52 ms (45 to 67)            |
| 31 positions | 3,769 ms (3,663 to 4,240) | 101 ms (86 to 126)  | 63 ms (45 to 79)            |
| 82 positions | 7,631 ms (one run)        | 130 ms (108 to 169) | 87 ms (70 to 117)           |

The first column has three runs per game except where noted, the others ten. No
Stockfish worker existed while a saved review was opened. Before this library, a
reload discarded the review, so the first column was also the price of coming
back.

The analysis itself does the same searches as before and takes as long. The test
that both builds have, timed from outside the page, gave these medians of three
runs each on the same computer:

| Game         | Before   | With the library |
| ------------ | -------- | ---------------- |
| 5 positions  | 1,052 ms | 1,028 ms         |
| 17 positions | 2,586 ms | 2,527 ms         |
| 31 positions | 4,127 ms | 4,067 ms         |

With the page slowed down to a quarter of its speed in a 390 px viewport, the
82-position review was back after 724 ms on reload and 414 ms from the library. A
game of 80 moves for each side, the longest one tried, took 20.5 s to analyze and
2.3 s to reload that way, against 9.0 s and 0.4 s at full speed. That is a
simulation, not a measurement on a phone.

## Limits

- Evidence is only as good as the search behind it. Reusing it repeats the same
  answer; it does not improve it.
- Evidence is not portable between browsers or devices.
- A fixed depth is reproducible for the same engine file and options. It is not a
  promise that another build of Stockfish 18 would agree.
