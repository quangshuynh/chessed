# Review player perspective

Chess.com-imported games initially orient the board toward the username used to
request the games. The reviewed player appears at the bottom and the opponent
appears at the top, whether the reviewed player has White or Black.

Manual PGNs do not identify a reviewed player and therefore start with White at
the bottom. **Your side** on the review page sets it. The choice turns the board,
is saved with the game, and decides which filters, results, and mistakes count as
the reader's own.

The **Flip Board** control only reverses the current view and moves the player
identity rows with their physical board sides. Selecting a different game resets
the board to that game's initial orientation.

Orientation is presentation state only. The move list remains conventional
White-then-Black score-sheet order, selected plies and reconstructed positions
do not change, sounds continue to use move metadata, and engine evaluations
remain White-relative.

## Responsive review layout

The opponent row, board, and reviewed-player row form one board stack. Review and
practice share the frame around it (`src/components/workspace.module.css`), so
the board keeps its place when moving between them.

| Screen                                | Layout                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------ |
| From 61.25rem wide                    | The board beside everything else                                                           |
| From 40rem wide, less than 32rem high | The same with a smaller board and less around it: a phone on its side, or a zoomed-in page |
| Anything else                         | One column: the board first, then its controls and the analysis                            |

The page always scrolls as a whole. Where there are two columns, the board and
its controls stay in sight while the analysis scrolls past them. Only the list of
moves has a scroll area of its own, so a long game does not push everything below
it out of reach.

The board is limited by both the width and the height that is left (`dvh`), to
between 16rem and 48rem. A phone on its side may go down to 13rem, so that board
and controls fit on the screen together. Pieces never shrink further than that.
