# Privacy

Chessed has no accounts, no advertising, no analytics, and no tracking. This page
says what stays on the device, what leaves it, and how to check that.

## What stays in the browser

- **Games.** Pasted text and chosen files are read in the browser and never
  uploaded.
- **Analysis.** Stockfish runs in the browser. Positions and results are not sent
  anywhere, neither during a review nor during practice.
- **The library.** Games, engine data, and practice results are kept in the
  browser's own storage. See [the local library](local-library.md).
- **Library filters.** They can contain a player's name, so they are kept in the
  tab and left out of the page's address.
- **Exports.** The Markdown report is created and saved locally.

## What leaves it

**Loading Chessed.** Like any website, the server that hosts Chessed sees the
address of each page it delivers, and pages behind a visible link may be fetched
ahead of a click. The address of a review or an exercise contains the game's id,
and possibly a move number and a side. The id is a digest of the game. It
contains no names, but anyone who already has the same game can compute the same
id.

**Looking up a Chess.com username.** The name goes to Chessed's server, which
asks Chess.com's public API for that player's most recent games: at most 20, from
the last three monthly archives. The server keeps an answer to avoid asking again
at once, and refreshes it after 60 seconds.

**Opening a game found that way.** Chessed asks for the public profiles of both
players the same way, to show their pictures. The pictures come from Chess.com
through Next.js image optimization, so Chess.com does not see the reader's
address. Names in pasted PGNs are never looked up.

Chessed never asks for a Chess.com password, and never reads anything that is not
public.

## Keeping and removing data

Saving can be switched off in Settings. Games then last as long as the tab. Games
saved earlier stay until they are removed, one by one in the library or all at
once in Settings. "Remove all games" also clears what the tab remembers.

Clearing the browser's site data removes everything Chessed has stored.
[Browsers may also do so themselves](local-library.md#when-the-browser-removes-everything).

## Checking this

The browser's network panel shows every request. A browser test
(`e2e/privacy.spec.ts`) records all of them from pasting a game to practicing it,
and fails if one goes to another site, sends data, or names a player. Another one
makes sure that opening a saved review does not even request the engine.

This describes the code in this repository. Whoever hosts a copy decides what
their server and its provider record.
