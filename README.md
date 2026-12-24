<p align="center">
  <img src="docs/images/chessed-logo.png" alt="Chessed" width="160">
</p>

# Chessed

[![CI](https://github.com/quangshuynh/chessed/actions/workflows/ci.yml/badge.svg)](https://github.com/quangshuynh/chessed/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/quangshuynh/chessed)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)](https://www.typescriptlang.org/)

Chessed reviews your chess games and lets you practice the mistakes you made in
them. It is an open-source web application that runs the engine and keeps your
games in your own browser. There is no account, and every number it shows comes
from a documented method.

> Chessed is independent and **not affiliated with or endorsed by Chess.com**.

![A finished review: the board, the evaluation graph with its key moments, and the explanation of the selected move](docs/images/review-desktop.png)

## What you can do

**Import a game.** Look up a Chess.com username, paste a PGN, or open a PGN file.
Files with several games let you choose one. Games from custom positions work too.

**Review it.** Stockfish analyzes every position on your device. You get each
player's accuracy, a label and an explanation for every move, an evaluation graph,
and a summary of the moments that decided the game. The report can be exported as
Markdown.

**Practice your mistakes.** Chessed puts you back into the position before each
mistake and asks for a better move. Any move that is strong enough counts, not
only the engine's first choice. You can ask for a hint, try again, or see the
solution, and then explore the lines on the board.

**Come back to it.** Games, reviews, and practice results are kept in a library
you can search, filter, and sort. A saved review opens without running the engine
again.

![Practice: an answer that counts although it is not the engine's first choice, with the lines behind both](docs/images/practice-desktop.png)

<p align="center">
  <img src="docs/images/review-mobile.png" alt="A review on a phone" width="260">
  &nbsp;&nbsp;
  <img src="docs/images/practice-mobile.png" alt="Practice on a phone" width="260">
  &nbsp;&nbsp;
  <img src="docs/images/library-mobile.png" alt="The library on a phone" width="260">
</p>

The board can be used with a mouse, by touch, and entirely from the keyboard.

## Your data

Games you paste or open never leave the browser, and neither does their analysis.
A username you look up goes to Chess.com's public API through Chessed's server.
[Privacy](docs/privacy.md) lists every case, and a browser test checks it.

The library lives in one browser on one device. Clearing the site's data removes
it, and there is no backup yet.

## Running it

```bash
npm ci
npm run dev
```

Open http://localhost:3000. Chessed needs Node 22.22.2, 24.15, or 26 and later. It
needs no keys, environment variables, or services.
[Development](docs/development.md) describes the checks, the browser tests, and how
to change things that people have saved.

## How it works

```text
Chess.com or PGN -> positions -> Stockfish in a Web Worker -> evidence, saved locally
                                                                |
                         accuracy, labels, explanations, summary, exercises
```

Only what the engine observed is stored. Everything Chessed concludes from it is
worked out again whenever a game is opened, by methods that are written down:

| Question                                                | Method                                                                                                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| How good was this move?                                 | [Move quality](docs/move-quality.md), [classification](docs/move-classification.md), [Great, Brilliant, and Miss](docs/special-move-classification.md) |
| How accurate was each player?                           | [Chessed Accuracy](docs/accuracy-scoring.md)                                                                                                           |
| Why did the move get this label?                        | [Move explanations](docs/move-explanations.md), from evidence only                                                                                     |
| What decided the game?                                  | [Game summary](docs/game-summary.md), [evaluation graph](docs/evaluation-graph.md)                                                                     |
| Which mistakes are practiced, and which answers count?  | [Practicing your mistakes](docs/mistake-training.md)                                                                                                   |
| When is a saved analysis used again?                    | [Reusing engine analysis](docs/analysis-cache.md)                                                                                                      |
| What is stored, and what if storage is full or damaged? | [Local game library](docs/local-library.md)                                                                                                            |

More detail: [Stockfish in the browser](docs/stockfish-analysis.md),
[whole-game review](docs/whole-game-review.md),
[board and player perspective](docs/review-player-perspective.md),
[navigation and export](docs/review-export.md),
[avatars and sounds](docs/player-avatars-and-sounds.md).

### Estimated performance: evaluated and dropped

Chessed does not estimate a rating from a game. A preregistered calibration on 480
games found that a richer model did not beat an honestly fitted accuracy-only
baseline on untouched holdout data. This is a rejected result, not deferred work;
see [the performance research](docs/game-performance-research.md).

## Known limitations

- Reviews use the lite build of Stockfish 18 at depth 12, with deeper searches for
  close calls. That is strong, but not final: a deeper search can disagree.
- Practice builds on the review, so it does not offer mistakes the review missed.
- Explanations state what the evidence shows. They are not coaching, strategic
  advice, or opening theory.
- A Chess.com lookup lists at most 20 games from the player's last three active
  months. Other sites work through their PGN.
- Only standard chess is supported.
- There is no sync, backup, or bulk import. The [roadmap](docs/roadmap.md) says what
  comes next.
- Automated tests run in Chromium. Phone layouts and slow devices are simulated;
  no physical phone has been measured.

## Built with

Next.js (App Router), React, and strict TypeScript, tested with Vitest and
Playwright. Chessed builds on:

- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause)
- [react-chessboard](https://github.com/Clariity/react-chessboard) (MIT)
- [Stockfish.js 18](https://github.com/nmrugg/stockfish.js) (GPLv3; unmodified lite single-threaded build, with its license in `public/stockfish/Copying.txt`)

Chessed's own code is under the [MIT license](LICENSE).
