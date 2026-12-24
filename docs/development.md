# Development

## Setup

Chessed needs Node 22 (from 22.22.2), 24 (from 24.15), or 26 and later; see
`engines` in `package.json`. There are no environment variables, keys, or services
to set up.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. The browser tests also need Chromium once:

```bash
npx playwright install chromium
```

## Where things belong

| Folder             | Contains                                                                          | Must not contain                                   |
| ------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------- |
| `src/lib/chess`    | PGN, legal moves, positions, time controls. chess.js decides what is legal        | Rules of chess written by hand                     |
| `src/lib/sources`  | Public game sources, currently Chess.com                                          | Scraping, passwords                                |
| `src/lib/analysis` | The Stockfish worker, UCI, the search plan, and the analysis of a whole game      | Classifications                                    |
| `src/lib/review`   | The review: move quality, classification, accuracy, explanations, and the summary | React, UCI, storage, game sources                  |
| `src/lib/training` | [Practice](mistake-training.md): choosing positions, judging answers, a sitting   | React, UCI, storage                                |
| `src/lib/library`  | [The library](local-library.md) and [reuse of evidence](analysis-cache.md)        | React. Only `game-library.ts` reads or writes data |
| `src/lib/settings` | The reader's preferences                                                          |                                                    |
| `src/components`   | Everything visible                                                                | Decisions about chess, scores, or storage          |
| `src/app`          | Routes, metadata, and the Chess.com proxy                                         |                                                    |

```text
PGN or Chess.com
  -> game with every position          src/lib/chess
  -> raw engine observations           src/lib/analysis     (stored by src/lib/library)
  -> review                            src/lib/review       (derived on every load)
  -> summary and exercises             src/lib/review, src/lib/training
  -> pages                             src/components
```

Evaluations are White-relative everywhere, and a mate is never turned into
centipawns. The conversion to a player's side happens in one place,
`toPlayerRelativeEvaluation` in `src/lib/review/move-quality.ts`.

## Checks

| Command             | Checks                                               |
| ------------------- | ---------------------------------------------------- |
| `npm run format`    | Prettier. `npm run format:write` fixes what it finds |
| `npm run lint`      | ESLint                                               |
| `npm run typecheck` | TypeScript in strict mode                            |
| `npm run test`      | Unit and component tests (Vitest)                    |
| `npm run build`     | The production build                                 |
| `npm run test:e2e`  | Complete workflows with the real engine in Chromium  |
| `npm audit`         | Known vulnerabilities in dependencies                |
| `git diff --check`  | Whitespace errors                                    |

CI runs all of them except `format`, `audit`, and the whitespace check, on every
pushed branch and pull request.

### Browser tests

- They test the last production build, not the source. Run `npm run build` after
  every change to `src` or `public`.
- They use port 3100. A server that already listens there is reused, so make sure
  that it serves this checkout.
- Most of them start from a small library that the real engine has reviewed once
  per run (`e2e/fixtures.ts`).
- `e2e/layout.spec.ts` opens every page at twelve sizes. It fails if something is
  wider than the screen, if a part other than the list of moves scrolls on its
  own, or if the page logs an error.
- `e2e/accessibility.spec.ts` uses the keyboard alone, a high contrast mode, and a
  slowed-down processor.
- The files run side by side, the tests of one file one after another. On a
  computer with many cores, `npm run test:e2e -- --fully-parallel --workers=8` is
  faster.
- Traces of failures are written to `test-results`. In CI they are attached to
  the run.

### Longer runs

These are skipped by `npm run test:e2e` and have commands of their own:

| Command                                | Purpose                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run test:e2e:perf`                | [Analyzing compared with reopening](analysis-cache.md#measurements)           |
| `npm run test:e2e:soak`                | [A long game under mobile throttling](browser-confirmation-soak.md)           |
| `npm run test:practice-calibration`    | [The practice rules on real games](mistake-training.md#how-the-rules-hold-up) |
| `npm run test:calibration`             | [Great, Brilliant, and Miss](special-classification-calibration.md)           |
| `npm run test:accuracy-calibration`    | [Accuracy](accuracy-scoring.md)                                               |
| `npm run test:performance-calibration` | [The rejected performance estimate](game-performance-research.md)             |

Run measurements on an otherwise idle computer, one at a time, and name the
computer with the numbers.

## Changing something that people have saved

A library outlives the version that wrote it. Before changing one of these, know
what happens to existing data:

| Change                                          | What to do                                                                                       | What readers notice                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| The engine file                                 | Replace the files in `public/stockfish`, and update `ENGINE_BUILD`. A test compares the checksum | Saved reviews are outdated and can be analyzed again    |
| A search depth or number of lines               | Change `REVIEW_SEARCH_PLAN`, and give it a new `version`                                         | The same                                                |
| Which positions get extra searches              | Give `REVIEW_METHODOLOGY_VERSION` a new value                                                    | The same                                                |
| The shape of stored observations                | Raise `EVIDENCE_SCHEMA_VERSION`                                                                  | The same                                                |
| Accuracy, explanations, summary, practice rules | Give the method a new version                                                                    | Saved games show the new result the next time they open |
| The stores or fields of the database            | Append a step to `LIBRARY_MIGRATIONS`. Never edit a released one                                 | Nothing                                                 |
| Game ids or content keys                        | Do not. Every saved game would be orphaned                                                       |                                                         |

## Things that have gone wrong before

- **The order of CSS modules differs between development and production.** If two
  classes on one element set the same property with equal specificity, the winner
  can change in the build. Let one class own a property, or raise the specificity
  on purpose.
- **A focused element that disappears takes the focus with it.** Wherever a button
  replaces itself, focus has to move somewhere useful
  (`src/components/use-focus-handover.ts`). The same happens to a button that
  becomes `disabled`, so buttons that may have the focus use `aria-disabled`.
- **A panel that scrolls on its own hides what lies below its edge.** Pages scroll
  as a whole, and the board stays in sight beside them.
- **A browser can refuse to store something and still have room.** What a write is
  charged and what a deletion frees are different numbers; see
  [when the browser runs out of space](local-library.md#when-the-browser-runs-out-of-space).
- **A sliding piece cannot be picked up,** and dnd-kit ignores clicks for 50 ms
  after a drop. `e2e/helpers.ts` has helpers that wait for both.
- **Text files use LF** on every platform (`.gitattributes`).

## Regenerating sounds

`node scripts/generate-chessed-sounds.mjs` writes the four move sounds. They are
generated, so no recordings need a license.
