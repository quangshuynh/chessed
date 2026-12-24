# Roadmap

What could come next, with the conditions under which it would count as done.
The order is a recommendation. None of it is promised.

## Next: take the library with you

A library exists in one browser only, and the browser may delete it. That is the
largest gap for somebody who uses Chessed regularly.

**Backup and restore.** Done when:

- one click saves the whole library as a file, with games, engine evidence, and
  practice results, without any server;
- restoring it in an empty browser gives the same games, reviews, and practice
  results without an engine run;
- restoring into a library with games merges by game id, never loses a favorite
  mark or a practice result, and can be repeated without effect;
- a damaged, truncated, foreign, or newer file changes nothing and says why;
- the file format has a version and a page in this documentation.

**Import a whole collection.** Done when a PGN file with many games can be saved
in one step, with a count of new, known, and unreadable games, within the limits
of the library, and without blocking the page.

## Then: practice across games

Practice covers one game at a time. Done when:

- a sitting can draw open positions from every analyzed game of one player;
- positions that needed help come back later, by a rule that is written down and
  tested, not by an invented score;
- the library shows what is due without loading any evidence.

## Broader evidence

- **More browsers.** The browser tests run in Chromium. Firefox and WebKit should
  pass the import, analysis, storage, and practice tests in CI.
- **Real devices.** Mobile results are simulations. Done when loading, analysis,
  memory, and touch input have been measured on at least one mid-range Android
  phone and one iPhone, with the numbers in this documentation.
- **Screen readers.** The interface is tested with automated checks and by
  keyboard. Done when import, review, and practice have each been completed with
  NVDA and with VoiceOver.

## Loading the engine less often

The engine file has 7.3 MB (about 5.6 MB compressed) and is checked again with
the server on every start. Done when a second analysis works without a network
connection, and an update of the engine is still picked up at once.

## More sources

A public Lichess import would fit behind the same boundary as Chess.com. Done
when a username search lists recent games, a game opens with players, result, and
time control, and the same game pasted as PGN is recognized as the same one.

## Decided against

- **Estimated ratings or performance.** A preregistered calibration
  [rejected it](game-performance-research.md). It should not return without new
  evidence that beats the same baseline.
- **Accounts and a server database.** Everything Chessed offers works without
  them, and [privacy](privacy.md) is easier to promise.
- **Generated coaching text.** Explanations stay limited to what the evidence
  supports.
