# Game summary

The summary under a finished review says what turned the game, what each player's
mistakes had in common, and what is worth practicing. It is a pure function of
the completed review (`src/lib/review/game-summary.ts`). It runs no engine, adds
no score, and changes no classification.

![The summary: key moments on the left, both players in the middle, and what the review is based on](images/summary-desktop.png)

## Key moments

A key moment is a move that gave up at least 0.075 of outcome expectation, the
line at which a review starts to speak of a mistake (see
[move classification](move-classification.md)). At most five are shown, the
costliest ones, in game order. The move that decided the game is always among
them. The engine's own first choice is never a key moment: if the evaluation
falls after it, the earlier search was too hopeful, which says nothing about the
move.

Each moment names the evaluation before and after the move and is described in
one of these ways:

| Description                       | Condition                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| It decided the game               | It changed which side was clearly better, and the winner stayed clearly better in every position from there to the end |
| It turned the game                | It changed which side was clearly better                                                                               |
| It gave part of an advantage back | The mover was clearly better before and after                                                                          |
| It made a bad position worse      | The opponent was clearly better before and after                                                                       |
| It tipped the balance             | Neither side was clearly better before or after                                                                        |

"Clearly better" uses the bands of the
[move explanations](move-explanations.md): 1.5 pawns or more, or a forced mate.
A game without a winner has no deciding move. A slow drift that no single move
caused is not presented as a moment.

Selecting a moment shows its position on the board.

## Players

For each player the summary lists accuracy, the number of blunders, mistakes,
misses, and inaccuracies, and then groups the mistakes, blunders, and misses by
what the evidence shows about them. A move counts under the label it carries in
the move list, so a Miss is not also counted as a mistake. The groups are:

- allowed a forced mate
- missed a forced mate
- lost material
- missed a win of material
- missed a stronger forcing line
- gave ground

The group is the reason the move explanation already established for that move.
"Gave ground" is the honest remainder: the evaluation fell, and the evidence does
not say more. Every move in a group is a link to its position.

## What to practice

The recommendation counts the player's [practice positions](mistake-training.md),
names the costliest one, and says what several of them have in common if at least
two share a theme. A player without such positions is told so.

## About this review

The summary states which engine searched how many positions and to what depth, and
whether the last position ended the game by rule. If a position has no evidence,
the summary says that it was left out. The Markdown export is offered here too.

## Left out on purpose

- **Game phases.** There is no rule for where an opening ends that would not be
  arbitrary, so no numbers are given per phase.
- **Coaching.** The summary makes no claims about style, habits, or plans, and
  recommends nothing beyond the positions themselves.
- **Ratings.** See the [performance research](game-performance-research.md).
