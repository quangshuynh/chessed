"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { plural } from "@/components/format";
import { PageMessage, UnreachableLibrary } from "@/components/page-message";
import { getGameLibrary } from "@/lib/library/browser-library";
import type {
  GameLibrary,
  LibraryListing,
  RemovedGame,
} from "@/lib/library/game-library";
import {
  DEFAULT_LIBRARY_QUERY,
  countFilters,
  filterLibrary,
  perspectiveOf,
} from "@/lib/library/library-query";
import type { SavedGame } from "@/lib/library/saved-game";

import { FavoriteButton } from "./favorite-button";
import { gameName, GameList, GameRow } from "./game-list";
import { LibraryFilters, LibrarySort } from "./library-filters";
import styles from "./library-page.module.css";
import {
  useBrowserLibrary,
  useLibraryListing,
  usePreferences,
} from "./use-library";
import { useLibraryQuery } from "./use-library-query";

/** Enough to browse, few enough to stay quick with a full library. */
const ROWS_PER_PART = 50;

export function LibraryPage({ library: provided }: { library?: GameLibrary }) {
  const library = useBrowserLibrary(provided, getGameLibrary);
  const state = useLibraryListing(library);
  if (!library || state.status === "loading") {
    return <PageMessage>Opening your library…</PageMessage>;
  }
  if (state.status === "failed") return <UnreachableLibrary />;
  return <Library library={library} listing={state.listing} />;
}

/** Why games opened now will not be here next time, or null when they will. */
function useSavingProblem(library: GameLibrary): string | null {
  const { saveGames } = usePreferences();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    library.deviceProblem().then(
      (problem) => active && setUnavailable(problem !== null),
      () => active && setUnavailable(true),
    );
    return () => {
      active = false;
    };
  }, [library]);
  if (unavailable) {
    return "This browser does not let Chessed store anything, so games are only here until you close this tab.";
  }
  return saveGames
    ? null
    : "Saving is turned off in Settings, so games you open now are only here until you close this tab.";
}

function Library({
  library,
  listing,
}: {
  library: GameLibrary;
  listing: LibraryListing;
}) {
  const { entries, unreadable } = listing;
  const { practiceInaccuracies } = usePreferences();
  const scope = { includeInaccuracies: practiceInaccuracies };
  const savingProblem = useSavingProblem(library);
  const [query, setQuery] = useLibraryQuery();
  const [removed, setRemoved] = useState<{
    game: SavedGame;
    records: RemovedGame;
  } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** A restored game that focus should return to once it is listed. */
  const restoredRef = useRef<string | null>(null);

  useEffect(() => {
    const id = restoredRef.current;
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const row = id && rows.find(({ dataset }) => dataset.gameId === id);
    if (!row) return;
    restoredRef.current = null;
    row.querySelector("a")?.focus();
  }, [entries]);

  async function change(work: () => Promise<unknown>, problem: string) {
    setFailure(null);
    await work().catch(() => setFailure(problem));
  }
  const remove = (game: SavedGame) =>
    change(
      async () => {
        const records = await library.removeGame(game.id);
        if (records) setRemoved({ game, records });
      },
      `${gameName(game)} could not be removed. Try again.`,
    );
  const restore = ({ game, records }: NonNullable<typeof removed>) =>
    change(
      async () => {
        restoredRef.current = game.id;
        await library.restoreGame(records);
        setRemoved(null);
      },
      `${gameName(game)} could not be brought back. Try again.`,
    );

  const found = filterLibrary(entries, query, scope);
  const total = plural(entries.length, "game");

  const notices = (
    <>
      {savingProblem && <p className="notice">{savingProblem}</p>}
      {unreadable.length > 0 && (
        <div className={`notice ${styles.damaged}`}>
          <p>
            {unreadable.length === 1
              ? "1 saved game is damaged and cannot be opened."
              : `${unreadable.length} saved games are damaged and cannot be opened.`}
          </p>
          <button
            type="button"
            className="button button-small"
            onClick={() =>
              void change(
                () =>
                  Promise.all(unreadable.map((id) => library.removeGame(id))),
                "The damaged games could not be removed. Try again.",
              )
            }
          >
            {unreadable.length === 1 ? "Remove it" : "Remove them"}
          </button>
        </div>
      )}
      {failure && (
        <p className="notice" data-tone="error" role="alert">
          {failure}
        </p>
      )}
    </>
  );
  const undo = removed && (
    <UndoBar
      key={removed.game.id}
      name={gameName(removed.game)}
      onUndo={() => void restore(removed)}
      onDismiss={() => setRemoved(null)}
    />
  );

  if (entries.length === 0) {
    return (
      <main className={styles.page}>
        <h1>No games yet</h1>
        <p>
          Every game you open is kept here with its review and your practice
          results, on this device only.
        </p>
        {notices}
        <p>
          <Link href="/" className="button button-primary">
            Open a game
          </Link>
        </p>
        {undo}
      </main>
    );
  }
  return (
    <main className={styles.page}>
      <header className={styles.title}>
        <h1>Library</h1>
        <Link href="/" className="button">
          Open a game
        </Link>
      </header>
      {notices}
      <LibraryFilters query={query} onChange={setQuery} />
      <div className={styles.toolbar}>
        <p role="status">
          {found.length === entries.length
            ? total
            : `${found.length} of ${total}`}
        </p>
        {countFilters(query) > 0 && (
          <button
            type="button"
            className="text-link"
            onClick={() =>
              setQuery({ ...DEFAULT_LIBRARY_QUERY, sort: query.sort })
            }
          >
            Clear filters
          </button>
        )}
        <LibrarySort query={query} onChange={setQuery} />
      </div>
      {found.length > 0 ? (
        <GameList
          label="Saved games"
          entries={found}
          size={ROWS_PER_PART}
          columnNames
          listRef={listRef}
        >
          {(entry) => {
            const { game } = entry;
            const name = gameName(game);
            return (
              <GameRow
                key={game.id}
                entry={entry}
                side={perspectiveOf(game, query.player)}
                scope={scope}
                controls={
                  <>
                    <FavoriteButton
                      favorite={game.favorite}
                      gameName={name}
                      onChange={(favorite) =>
                        void change(
                          () => library.setFavorite(game.id, favorite),
                          `${name} could not be changed. Try again.`,
                        )
                      }
                    />
                    <button
                      type="button"
                      className={`button button-quiet ${styles.icon}`}
                      aria-label={`Remove ${name}`}
                      title="Remove from the library"
                      onClick={() => void remove(game)}
                    >
                      <Cross />
                    </button>
                  </>
                }
              />
            );
          }}
        </GameList>
      ) : (
        <p className={styles.nothing}>No saved game matches these filters.</p>
      )}
      <p className={styles.storage}>
        Games are stored on this device only.{" "}
        <Link href="/settings" className="text-link">
          Manage storage
        </Link>
      </p>
      {undo}
    </main>
  );
}

function Cross() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function UndoBar({
  name,
  onUndo,
  onDismiss,
}: {
  name: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const undoRef = useRef<HTMLButtonElement>(null);
  // The button that removed the game went with it.
  useEffect(() => undoRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className={styles.undo}>
      <p>Removed {name}.</p>
      <button ref={undoRef} type="button" className="button" onClick={onUndo}>
        Undo
      </button>
      <button
        type="button"
        className={`button button-quiet ${styles.icon}`}
        aria-label="Dismiss"
        title="Dismiss"
        onClick={onDismiss}
      >
        <Cross />
      </button>
    </div>
  );
}
