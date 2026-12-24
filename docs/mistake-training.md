# Practicing your mistakes

A finished review becomes a set of exercises: the positions in which one player
had a clearly better move than the one played. This page defines which positions
are offered, how an answer is judged, how the rules held up on real games, and
where the method ends. Its version is `chessed-training-v1`, and its numbers are
in [`src/lib/training/policy.ts`](../src/lib/training/policy.ts).

The guiding rule is that a move different from the engine's first choice is not
wrong for that reason alone. What counts is what it costs.

## One scale for everything

Costs are measured on the outcome expectation the review already uses for
[classification](move-classification.md) and [accuracy](accuracy-scoring.md),
always from the side of the player to move:

```text
expectation(cp)     = 1 / (1 + exp(-cp / 410))
expectation(mate)   = 1 for the side that mates, 0 for the side that is mated
expectation(draw)   = 0.5
cost(move)          = expectation(best move) - expectation(move)
```

A mate score is never turned into centipawns. Every line drawn on that scale is
one the review already draws:

| Line            | In the review                                      | In practice                             |
| --------------- | -------------------------------------------------- | --------------------------------------- |
| A cost of 0.01  | A move is still Best                               | The review alone may accept an answer   |
| A cost of 0.025 | Good ends, Inaccuracy begins                       | An answer that costs less is accepted   |
| A cost of 0.075 | Mistake begins                                     | The review alone may refuse an answer   |
| +4.00 and -4.00 | Explanations speak of a winning or a lost position | Beyond them, the game counts as decided |

In an even position 0.025 is about 0.4 pawns and 0.075 about 1.2 pawns. At +3 it
is about 0.5 and 1.3, because the same centipawns decide less there.

## When a move is good enough

One rule decides which mistakes are worth practicing and which answers are
accepted. A move is good enough when

- it costs less than 0.025 against the strongest move, or
- the player is still winning after it (+4.00 or better).

**Short mates are different.** If the strongest move forces mate in three or
fewer, only a forced mate is good enough, however winning the alternative is. Any
forced mate will do, not only the shortest. When the mate is longer than that,
the ordinary rule decides, so another winning plan is accepted.

## Which positions are offered

A move of the chosen player becomes an exercise when all of this holds:

1. The review calls it a Mistake, a Blunder, or a Miss. Inaccuracies are added
   only if "Practice inaccuracies too" is switched on in Settings.
2. The engine's best move is known, and another move was played.
3. The move was not good enough by the rule above.
4. The position was not lost with every move (-4.00 or worse even with the best
   one).

The last two leave out moves that carry a label but changed nothing: a slower win
in a game that stayed won, or the choice between two lost endings. Forced moves
and positions without evidence are never exercises. A position that occurred more
than once is offered once, at its costliest.

One sitting holds up to ten positions: the costliest ones still open, shown in
game order. When nothing is open, the solved ones are offered again.

### A second look

The review searches at depth 12. While the player thinks, a search at depth 16
compares the best move with the game move once more, by the same rules. If it
finds nothing worth solving, the exercise is withdrawn with the words "This
position does not count" and the reason. It does not come back. A player is not
held to an error that Chessed itself no longer stands by. A position that was
solved before the second look was done stays solved.

## How an answer is judged

The first source that can decide does, and the engine comes last:

1. **The rules.** Checkmate always solves the position. An answer that ends the
   game in a draw (stalemate, a third repetition counting the game's own earlier
   positions, insufficient material, or the fifty-move rule) is worth 0.5 and is
   compared with the best move like any other.
2. **The game move itself** is recognized as such and counts as a wrong try.
3. **The finished review,** if it is clear-cut. The review ranked up to three
   moves in this position. The best move solves it, and so does a ranked move
   that costs at most 0.01. A ranked move is refused if it costs at least 0.075
   and leaves the player clearly short of winning (below about +3.00).
4. **A check** for everything in between and for every move the review did not
   rank. This is one search at depth 16, limited to the review's best move, the
   answer, and the game move. The engine forgets earlier searches first, so the
   same answer always gets the same verdict.

An answer is always held against the strongest move of the same search. A deep
evaluation of one is never set against a shallow evaluation of the other.

### Verdicts

| Shown as                       | When                                                                  | Counts as   |
| ------------------------------ | --------------------------------------------------------------------- | ----------- |
| Checkmate                      | The answer mates                                                      | Solved      |
| Best move                      | The review's first choice                                             | Solved      |
| Even better                    | The check prefers the answer to the review's first choice             | Solved      |
| Just as good                   | Costs at most 0.01                                                    | Solved      |
| Good move                      | Good enough in any other way; the text says how                       | Solved      |
| Better, but not enough         | At least 0.025 better than the game move, but not good enough         | A wrong try |
| That is the game move          | The move that was played                                              | A wrong try |
| Not this one                   | Anything else                                                         | A wrong try |
| This position does not count   | The check finds nothing worth solving here                            | Not counted |
| This move could not be checked | The engine is not available and the review does not settle the answer | Not counted |

After a wrong try the feedback uses only what is known about that move: the
engine's reply to it, the mate it allows, the mate it misses, or the draw it ends
in. It never names the solution.

An answer can be replaced by another one while it is being checked. Only the last
one counts.

### Without an engine

If Stockfish cannot be loaded, practice still works with what the review holds.
There is no second look then. A ranked move is accepted if it is good enough and
refused only if it is clear-cut, as in step 3. An unranked move is refused only if
the third-ranked move already falls that short, since every unranked move is worse
than that. Any other move is reported as not checkable and costs nothing.

## Help, and what is remembered

A hint names the piece to move and marks its square. The solution can be shown
at any time, and a position can be skipped. Tries are unlimited.

| Result                                                     | When                                   | Next time        |
| ---------------------------------------------------------- | -------------------------------------- | ---------------- |
| Solved on the first try                                    | No wrong try and no hint               | Counts as solved |
| Solved with a hint, on the second try, on try 3, and so on | After a hint or a wrong try            | Counts as solved |
| Solution shown                                             | The player asked for it                | Offered again    |
| Skipped                                                    | The player moved on                    | Offered again    |
| Does not count                                             | The second look or a check withdrew it | Left out         |

The latest result is kept for each position in [the library](local-library.md),
as soon as the player is done with that position. Skipping a position without a
try says nothing new and does not replace an earlier result. There is no score,
no rating, and no schedule.

## After the answer

The position stays open for a look at the lines behind it: the player's answer,
the best move, and the game move with the engine's continuation, each shown once.
If a check decided, all of them come from that check; otherwise all of them come
from the review. The depth is shown with them. Any legal move can be played on the
board from there, and the engine evaluates the position on request, at depth 16.

## Playing a move

Moves can be dragged, clicked square by square, or typed. The text field reads
standard notation and coordinates, such as `Nf3`, `Nbd7`, `e8=Q`, or `g1f3`, and
says so when a move is not legal or fits more than one piece. Legal destinations
are marked. Castling, en passant, and promotion work in all three ways, and a
promotion on the board asks for the piece. chess.js decides what is legal.

The board is one tab stop. The arrow keys move between squares, Enter or Space
picks up and puts down a piece, and Escape cancels. Each square announces its
piece and whether it is a possible move. After a verdict, focus moves to the next
useful control, and back to wherever the last move was made.

## Engine use

A sitting owns at most one Stockfish worker. It starts with the second look at the
first position, so the first unclear answer does not have to wait for it, and ends
with the sitting or the page. Every distinct answer is checked at most once per
sitting. An answer that is replaced or taken back stops its check.

Depth 16 is the depth at which the review confirms its own close calls, and about
as deep as an answer can wait for. Timed with the shipped engine in Node on thirty
moves in a closed Ruy Lopez (Intel Core i7-9700, a processor from 2019):

| Depth | Median   | Slowest  |
| ----- | -------- | -------- |
| 12    | 167 ms   | 271 ms   |
| 14    | 482 ms   | 922 ms   |
| 16    | 591 ms   | 1,404 ms |
| 18    | 2,487 ms | 3,875 ms |

The calibration below also times the check on exercises from twelve real games. On
a current desktop (AMD Ryzen 9 9950X3D) the median of 73 checks was 310 ms, 95 % took
at most 836 ms, and the slowest took 1,511 ms.

## How the rules hold up

`npm run test:practice-calibration` tries the rules on real games: 48 rated Lichess
games, twelve from each of four rating bands, out of a sample that was
[drawn for another purpose](game-performance-research.md). It reviews them with the
shipped engine, takes every exercise, and asks the same engine for a second opinion
at depth 20. These figures are from `calibration/results/practice-policy.json`. Two
complete runs gave exactly the same ones.

**Are the exercises worth solving?**

|                                                     | Blunders, mistakes, and misses | Inaccuracies, if switched on |
| --------------------------------------------------- | ------------------------------ | ---------------------------- |
| Offered by the review                               | 252                            | 417                          |
| Withdrawn by the second look                        | 4                              | 110                          |
| Left, although depth 20 finds nothing worth solving | 12 of 248                      | 40 of 307                    |
| Left, although depth 20 finds the solution too weak | 4 of 248                       | 4 of 307                     |

Depth 20 agrees with all four withdrawals in the first column, but not with 34 of
the 110 in the second. Inaccuracies are close calls and make much less reliable
exercises, which is why they are off at first. The four weak solutions cost 0.031,
0.034, 0.045, and 0.134 at depth 20. The last one is a mistake of its own.

**Are the answers judged fairly?** In every fourth of the remaining exercises, 62 in
all, every legal move was given as an answer, except the solution and the game move:

| Verdict            | Moves | Depth 20 disagrees                                                                                |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------- |
| Accepted           | 184   | With 30, of which 14 are in one position. They cost up to 0.071, so none of them became a mistake |
| Refused            | 1,727 | With 24                                                                                           |
| Exercise withdrawn | 63    | With none: it finds nothing to solve in those four positions either                               |
| Not settled        | 0     |                                                                                                   |

**Is there more than one answer?** Of the 58 exercises that stood, 25 accepted no
other move than the solution, 20 accepted one or two others, and 13 more than that.
Insisting on the engine's first choice would have turned down good moves in more
than half of them.

The second opinion comes from the same engine with more time, not from an
independent judge. The figures say how stable the verdicts are, not that they are
true.

## Limits

- **The engine is not the truth.** Depth 16 of the lite build is strong, but a
  deeper search can still disagree, as measured above, and most of all in long
  endgames and slow attacks. Now and then the solution itself is not the best move.
- **Mistakes the review did not see are not offered.** The review searches at
  depth 12, and practice builds on its labels.
- **A check compares at most three moves.** It would not notice a fourth move
  that is better than all of them. It also sees the position without the moves
  that led to it, so a repetition that is still to come goes unseen.
- **Long mates are treated as wins.** Giving up a mate in four or more for
  another winning line is accepted.
- **The lines are choices, not findings.** They were taken from the review so that
  both speak the same language. They were not fitted to how people learn.
- **Nothing here measures strength.** Practice does not produce a rating, and the
  number solved is not one. Estimated Performance was
  [researched and rejected](game-performance-research.md).

## Where the code is

| Module                                   | Responsibility                                  |
| ---------------------------------------- | ----------------------------------------------- |
| `src/lib/training/policy.ts`             | Every number of this page                       |
| `src/lib/training/judged-line.ts`        | When a move is good enough                      |
| `src/lib/training/practice-positions.ts` | Which positions are offered, and in what order  |
| `src/lib/training/judge-attempt.ts`      | Verdicts from the rules, the review, or a check |
| `src/lib/training/practice-engine.ts`    | At most one engine, asked as little as possible |
| `src/lib/training/practice-session.ts`   | The steps of a sitting, as a pure reducer       |
| `src/lib/training/feedback.ts`           | Wording, from the evidence of a verdict only    |
| `src/lib/training/exploration.ts`        | Walking through lines and branching off         |
| `src/lib/training/practice-outcome.ts`   | What is remembered and what is still open       |

All of it is independent of React and of raw UCI.
