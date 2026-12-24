# Local game library

Chessed keeps imported games, finished reviews, and practice results in the
browser. There is no account and no database server. This page describes what is
stored, how games are told apart, and what happens when storage is missing,
full, or damaged. How engine evidence is reused has
[its own page](analysis-cache.md), and so does [privacy](privacy.md).

![The library: seven games with their accuracy, result, evaluation, and the mistakes left to practice](images/library-desktop.png)

## What is stored

The library is one IndexedDB database named `chessed` with three stores:

| Store      | One record per             | Holds                                                                                                                                           |
| ---------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `games`    | Game                       | The PGN, facts read from it, the reader's side, the favorite mark, when it was imported and last opened, and the headline numbers of its review |
| `analyses` | Moves and analysis profile | The raw engine observations of one complete game, with a checksum                                                                               |
| `practice` | Game and side              | The latest outcome for every mistake practiced                                                                                                  |

Three preferences live in `localStorage` (`chessed.library.save.v1`,
`chessed.sound.enabled.v1`, and `chessed.practice.inaccuracies.v1`). The
library's filters live in `sessionStorage`, so they last as long as the tab.

A game record repeats facts such as names, result, and time class so that a list
never has to replay a thousand games. Everything except the reader's own choices
can be worked out again from the PGN, which is what makes repair possible.

## Which game is it?

Two questions need different answers, so every game has two keys
(`src/lib/library/identity.ts`):

- The **game id** answers "have I imported this already?". It names the record
  and appears in `/review/<id>` links.
- The **content key** answers "is this the same chess?". It covers the variant,
  the complete starting position, and the complete move sequence, and it decides
  which engine evidence belongs to the game.

The game id covers the content key plus one of two things:

1. **The published game.** When the import link, the `Link` tag, or the `Site`
   tag points at a Chess.com or Lichess game, that game's id on the site decides.
   Different spellings of the same link count as one.
2. **Nine tags otherwise:** `White`, `Black`, `Date`, `UTCDate`, `Time`,
   `UTCTime`, `Round`, `Event`, and `Site`. Case and extra spaces are ignored,
   and placeholders such as `?` or `????.??.??` count as absent.

It follows that:

- Importing a game again finds the saved one, even if the new copy has other
  comments, variations, annotations, ratings, or formatting.
- Two games with identical moves stay separate when their players, dates,
  rounds, or events differ. They share one set of engine evidence, so the second
  one opens with its review already done.
- A game from a custom position is never confused with the same moves played from
  the usual one.
- A game imported before and after its last moves were played becomes two games,
  because the moves are part of the identity.
- The same game copied from two places with differently spelled tags also becomes
  two games. Chessed does not guess that they are one.

A paste or file may hold several games. It is split wherever tags follow moves,
or, without any tags, wherever move 1 follows a result, and the reader chooses
which game to open.

Importing a saved game again never resets it. The favorite mark, review, and
practice stay. Facts that were missing, such as a rating or the time control, are
filled in. When the new import comes from a Chess.com username search, that
player becomes the reader's side.

These identities are a persistence contract. Changing how they are computed would
orphan every existing library.

## On the device or in the tab

A game lives in exactly one place. The device is preferred. When it cannot be
used, the game stays fully usable in the open tab, and the page says why:

| Reason                       | What Chessed says after "Kept until you reload or close this tab:"                        |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| Saving is switched off       | "saving is turned off in Settings."                                                       |
| The library is full          | "your library is full. Remove games you no longer need to make room."                     |
| The browser has no room      | "the browser has no storage space left for Chessed. You can free some up in Settings."    |
| Storage is missing or broken | "Chessed cannot store anything in this browser right now."                                |
| Favorites fill the space     | "reviews of your favorite games already fill the space for reviews." (The game is saved.) |

What a reload costs is the review, which has to be run again. The game itself
comes back, because its PGN is also noted in `sessionStorage`. Opening the game
later tries the device once more, so a game moves there by itself as soon as the
reason is gone, together with whatever the tab knows about it. If the device has
the game already, the two copies become one and lose nothing.

### When saved games cannot be reached

A browser can refuse to open the library although there is one. Pages then say
that saved games cannot be reached, never that there are none, and changes are
refused rather than half made. The advice depends on the cause:

| Cause                                             | Advice                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| The browser offers no IndexedDB                   | None; this browser does not let Chessed store anything                   |
| The browser blocks storage for the site           | Allow it, then reload the page                                           |
| A newer version of Chessed has opened the library | Reload the page to get that version here too                             |
| No answer within four seconds                     | Close other Chessed tabs, then reload the page                           |
| Anything else                                     | Reload the page; Chessed also asks again by itself at the next operation |

Only the last one is worth asking again, so the others are remembered until the
page is reloaded. Existing data is never touched in any of these cases.

## Limits

| Limit            | Value              | At the limit                                                            |
| ---------------- | ------------------ | ----------------------------------------------------------------------- |
| Saved games      | 1,000              | New games stay in the tab. Saved games are never removed automatically. |
| Complete reviews | 300                | The review of the game opened longest ago makes room                    |
| Engine data      | 48 MiB             | The same                                                                |
| One game's PGN   | 500,000 characters | The import is refused                                                   |
| One PGN file     | 10 MB              | The import is refused                                                   |

Only engine data is ever given up, because it can be computed again and games
cannot. Data from an earlier engine setup goes first, since nothing can be shown
from it any more. Reviews of favorite games are never given up for others. A game
that loses its engine data keeps its accuracy, mistake counts, ribbon, and
practice results, and its page says that analyzing it again brings the review
back.

The engine data of an 82-position game measured 95,303 bytes, so 300 long games
fit into 48 MiB. Browsers compress what they store: with 1,000 games and about 290
reviews, copied from a handful of real and invented games, Chromium reported 5 MB
in use, and the library page was on screen after 153 ms (AMD Ryzen 9 9950X3D).

### When the browser runs out of space

Browsers set their own quota, usually far above these limits. If a write fails
for lack of room, Chessed deletes engine data that nothing can be shown from and
tries again. If that is not enough, the game or review stays in the tab, and the
page says so and points to Settings, where space can be freed by hand. The
accuracy and mistake counts of such a review are still saved if they fit. A
failed write leaves nothing half written, because each change is a single
transaction.

Older reviews are not given up in this case, because that could be for nothing.
In Chromium 153 a write is charged about two bytes for every character, while
deleting a review of the same size frees only the space it takes up compressed,
about a tenth of that. Ten reviews might have to go to fit in one.

### When the browser removes everything

When a device runs low on space, browsers delete the data of whole sites, the
least recently used ones first. Safari may also remove a site's data after seven
days of browser use without any interaction with that site, and private windows
usually keep nothing once they are closed. "Ask the browser" in Settings requests
persistent storage, which protects against the first of these where the browser
agrees. It is requested only on a click, because some browsers show a question.

Clearing the browser's site data always removes the library. There is no backup
yet; see the [roadmap](roadmap.md).

## Damaged records

Nothing read from storage is trusted. Extensions, disk faults, and other versions
of Chessed can all change it.

- A **game** is checked field by field. If only its review numbers are damaged,
  they are dropped and derived again. If anything else is, the record is rebuilt
  from its PGN, provided the PGN still produces the same id. What the reader added
  to it (the favorite mark, the chosen side, the dates) stays as far as those
  fields are intact.
- **Engine data** must match its checksum and then pass the review builder, which
  compares every position and move with the game. If either fails, the data is
  discarded, and the page offers to analyze the game again.
- A **practice record** that cannot be read counts as no practice yet.
- A game whose PGN is gone cannot be repaired. The library says how many there
  are and offers to remove them.

## Schema changes

The database version is the number of steps in `LIBRARY_MIGRATIONS`
(`src/lib/library/indexeddb-storage.ts`), currently one. A released step is never
edited. A change to the stores is a new step at the end, which runs once for
every existing library. A step that fails is rolled back together with its
version, so the earlier library stays intact. An older Chessed that meets a newer
library leaves it alone.

Records have no version of their own. Anything that an older Chessed would
misread therefore needs a step too, even one that changes no record, because it
shuts out tabs that still run the older version. Review numbers do carry the
versions of the methods behind them, so numbers from an older method are not
shown as if they were current.

## Several tabs

Every change is announced to other Chessed tabs over a `BroadcastChannel`, and
open pages refresh themselves: a review finished in one tab appears in another
that shows the same game. Each change reads and writes within one transaction, so
two tabs cannot overwrite each other halfway. A tab that wants to upgrade the
library is never blocked, because the others let go of it.

## Removing data

- **One game** is removed from the library and from the tab's session. An undo
  brings back the game, its review, and its practice, until it is dismissed or the
  page is left. Several removals can be undone one after another, the latest first.
  If the device refuses the game by then, the tab keeps it. Engine data shared with
  another game stays.
- **Analysis data** can be removed under Settings, after a confirmation that says
  how many games it concerns. Games, their headline numbers, and practice results
  stay.
- **All games** can be removed under Settings, after a confirmation. This also
  clears what the current tab remembers: tab-only games, the last search, and the
  library's filters. Preferences stay.

## Finding a game

The library page searches by player and filters by color, result, time class,
date, review, and favorites. "Won" and "lost" are meant from one player's side:
the player searched for, otherwise the reader's own. A game for which Chessed
knows neither cannot match, and the page says how many were left out for that
reason. A date of which only the year is known matches every day of that year.

## Where the code is

| Module                                 | Responsibility                                          |
| -------------------------------------- | ------------------------------------------------------- |
| `src/lib/library/identity.ts`          | Game ids and content keys                               |
| `src/lib/library/game-library.ts`      | The only reader and writer of saved data, and its rules |
| `src/lib/library/storage.ts`           | The storage contract and its errors                     |
| `src/lib/library/indexeddb-storage.ts` | IndexedDB behind that contract, with migrations         |
| `src/lib/library/memory-storage.ts`    | The same contract for one tab, and for tests            |
| `src/lib/library/saved-game.ts`        | Game records: creating, merging, checking, rebuilding   |
| `src/lib/library/saved-analysis.ts`    | Engine evidence: encoding, checking, headline numbers   |
| `src/lib/library/retention.ts`         | Limits, and what makes room for what                    |
| `src/lib/library/library-query.ts`     | Search, filters, and sorting                            |

## Limits of this design

- A library belongs to one browser profile on one device. There is no sync, no
  export of the whole library, and no import of one.
- A collection of games is opened one game at a time. There is no bulk import.
- PGNs that chess.js cannot read are refused, for example ones with escaped
  quotes inside a tag or `%` lines before the first tag.
- Only standard chess is accepted. A PGN that names another variant is refused,
  because its moves could be legal and its analysis still wrong.
